// Package state reads the live lab state that the console shows with a LIVE LAB badge.
// Every value comes from the API server at request time; nothing is cached or invented.
package state

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

type Node struct {
	Name           string `json:"name"`
	Ready          bool   `json:"ready"`
	KubeletVersion string `json:"kubeletVersion"`
	InternalIP     string `json:"internalIP"`
}

type Vpc struct {
	Name         string   `json:"name"`
	Lab          string   `json:"lab,omitempty"`
	Managed      bool     `json:"managed"`
	Namespaces   []string `json:"namespaces"`
	StaticRoutes []string `json:"staticRoutes"`
	Peerings     []string `json:"peerings"`
	Subnets      []string `json:"subnets"`
}

type Subnet struct {
	Name      string   `json:"name"`
	Lab       string   `json:"lab,omitempty"`
	Managed   bool     `json:"managed"`
	Vpc       string   `json:"vpc"`
	CIDR      string   `json:"cidr"`
	Gateway   string   `json:"gateway"`
	Namespace []string `json:"namespaces"`
	UsingIPs  int64    `json:"usingIPs"`
	Available int64    `json:"availableIPs"`
	Ready     bool     `json:"ready"`
}

type SecurityGroup struct {
	Name    string `json:"name"`
	Lab     string `json:"lab,omitempty"`
	Ingress int    `json:"ingressRules"`
	Egress  int    `json:"egressRules"`
}

type Pod struct {
	Namespace string `json:"namespace"`
	Name      string `json:"name"`
	Lab       string `json:"lab,omitempty"`
	Phase     string `json:"phase"`
	Ready     bool   `json:"ready"`
	IP        string `json:"ip"`
	Subnet    string `json:"subnet,omitempty"`
}

type Namespace struct {
	Name string `json:"name"`
	Lab  string `json:"lab,omitempty"`
	Pods []Pod  `json:"pods"`
}

// State is the response of GET /api/v1/state.
type State struct {
	Source         string          `json:"source"` // always "live"
	GeneratedAt    time.Time       `json:"generatedAt"`
	K8sVersion     string          `json:"kubernetesVersion"`
	KubeOvnVersion string          `json:"kubeOvnVersion"`
	Nodes          []Node          `json:"nodes"`
	Vpcs           []Vpc           `json:"vpcs"`
	Subnets        []Subnet        `json:"subnets"`
	SecurityGroups []SecurityGroup `json:"securityGroups"`
	LabNamespaces  []Namespace     `json:"labNamespaces"`
	Labs           []string        `json:"labs"`
	Warnings       []string        `json:"warnings,omitempty"`
}

var (
	gvkNode   = schema.GroupVersionKind{Version: "v1", Kind: "Node"}
	gvkNS     = schema.GroupVersionKind{Version: "v1", Kind: "Namespace"}
	gvkPod    = schema.GroupVersionKind{Version: "v1", Kind: "Pod"}
	gvkVpc    = schema.GroupVersionKind{Group: "kubeovn.io", Version: "v1", Kind: "Vpc"}
	gvkSubnet = schema.GroupVersionKind{Group: "kubeovn.io", Version: "v1", Kind: "Subnet"}
	gvkSG     = schema.GroupVersionKind{Group: "kubeovn.io", Version: "v1", Kind: "SecurityGroup"}
)

func str(o map[string]interface{}, f ...string) string {
	s, _, _ := unstructured.NestedString(o, f...)
	return s
}

func strs(o map[string]interface{}, f ...string) []string {
	s, _, _ := unstructured.NestedStringSlice(o, f...)
	if s == nil {
		s = []string{}
	}
	return s
}

func num(o map[string]interface{}, f ...string) int64 {
	v, found, _ := unstructured.NestedFieldNoCopy(o, f...)
	if !found {
		return 0
	}
	switch n := v.(type) {
	case int64:
		return n
	case float64:
		return int64(n)
	}
	return 0
}

func condTrue(o map[string]interface{}, typ string) bool {
	conds, _, _ := unstructured.NestedSlice(o, "status", "conditions")
	for _, c := range conds {
		m, _ := c.(map[string]interface{})
		if m["type"] == typ && m["status"] == "True" {
			return true
		}
	}
	return false
}

// Read collects the live state. Partial failures become warnings, never fake data.
func Read(ctx context.Context, c kube.Cluster) *State {
	s := &State{Source: "live", GeneratedAt: time.Now().UTC(), Nodes: []Node{}, Vpcs: []Vpc{}, Subnets: []Subnet{}, SecurityGroups: []SecurityGroup{}, LabNamespaces: []Namespace{}, Labs: []string{}}
	warn := func(what string, err error) { s.Warnings = append(s.Warnings, fmt.Sprintf("%s: %v", what, err)) }
	labs := map[string]bool{}
	note := func(o *unstructured.Unstructured) string {
		l := o.GetLabels()[guard.LabelLab]
		if l != "" && o.GetLabels()[guard.LabelManaged] == "true" {
			labs[l] = true
		}
		return l
	}

	if v, err := c.Version(ctx); err != nil {
		warn("version", err)
	} else {
		s.K8sVersion = v
	}
	ctrl := guard.Ref{Group: "apps", Version: "v1", Kind: "Deployment", Namespace: "kube-system", Name: "kube-ovn-controller"}
	if d, err := c.Get(ctx, ctrl); err != nil || d == nil {
		warn("kube-ovn version", fmt.Errorf("deployment kube-system/kube-ovn-controller: %v", err))
	} else {
		cs, _, _ := unstructured.NestedSlice(d.Object, "spec", "template", "spec", "containers")
		if len(cs) > 0 {
			img, _ := cs[0].(map[string]interface{})["image"].(string)
			if i := strings.LastIndex(img, ":"); i > 0 {
				s.KubeOvnVersion = img[i+1:]
			}
		}
	}

	if ns, err := c.List(ctx, gvkNode, ""); err != nil {
		warn("nodes", err)
	} else {
		for _, n := range ns {
			node := Node{Name: n.GetName(), Ready: condTrue(n.Object, "Ready"), KubeletVersion: str(n.Object, "status", "nodeInfo", "kubeletVersion")}
			addrs, _, _ := unstructured.NestedSlice(n.Object, "status", "addresses")
			for _, a := range addrs {
				m, _ := a.(map[string]interface{})
				if m["type"] == "InternalIP" {
					node.InternalIP, _ = m["address"].(string)
				}
			}
			s.Nodes = append(s.Nodes, node)
		}
	}

	if vs, err := c.List(ctx, gvkVpc, ""); err != nil {
		warn("vpcs", err)
	} else {
		for i := range vs {
			v := &vs[i]
			x := Vpc{Name: v.GetName(), Lab: note(v), Managed: v.GetLabels()[guard.LabelManaged] == "true", Namespaces: strs(v.Object, "spec", "namespaces"), StaticRoutes: []string{}, Peerings: []string{}, Subnets: strs(v.Object, "status", "subnets")}
			rs, _, _ := unstructured.NestedSlice(v.Object, "spec", "staticRoutes")
			for _, r := range rs {
				m, _ := r.(map[string]interface{})
				x.StaticRoutes = append(x.StaticRoutes, fmt.Sprintf("%v via %v", m["cidr"], m["nextHopIP"]))
			}
			ps, _, _ := unstructured.NestedSlice(v.Object, "spec", "vpcPeerings")
			for _, p := range ps {
				m, _ := p.(map[string]interface{})
				x.Peerings = append(x.Peerings, fmt.Sprintf("%v (%v)", m["remoteVpc"], m["localConnectIP"]))
			}
			s.Vpcs = append(s.Vpcs, x)
		}
	}

	if ss, err := c.List(ctx, gvkSubnet, ""); err != nil {
		warn("subnets", err)
	} else {
		for i := range ss {
			o := &ss[i]
			s.Subnets = append(s.Subnets, Subnet{Name: o.GetName(), Lab: note(o), Managed: o.GetLabels()[guard.LabelManaged] == "true",
				Vpc: str(o.Object, "spec", "vpc"), CIDR: str(o.Object, "spec", "cidrBlock"), Gateway: str(o.Object, "spec", "gateway"),
				Namespace: strs(o.Object, "spec", "namespaces"), UsingIPs: num(o.Object, "status", "v4usingIPs"),
				Available: num(o.Object, "status", "v4availableIPs"), Ready: condTrue(o.Object, "Ready")})
		}
	}

	if gs, err := c.List(ctx, gvkSG, ""); err != nil {
		warn("security groups", err)
	} else {
		for i := range gs {
			o := &gs[i]
			in, _, _ := unstructured.NestedSlice(o.Object, "spec", "ingressRules")
			eg, _, _ := unstructured.NestedSlice(o.Object, "spec", "egressRules")
			s.SecurityGroups = append(s.SecurityGroups, SecurityGroup{Name: o.GetName(), Lab: note(o), Ingress: len(in), Egress: len(eg)})
		}
	}

	sel := guard.LabelManaged + "=true," + guard.LabelSystem + "!=true"
	nss, err := c.List(ctx, gvkNS, sel)
	if err != nil {
		warn("lab namespaces", err)
	}
	pods, perr := c.List(ctx, gvkPod, "")
	if perr != nil {
		warn("pods", perr)
	}
	for i := range nss {
		n := &nss[i]
		ns := Namespace{Name: n.GetName(), Lab: note(n), Pods: []Pod{}}
		for j := range pods {
			p := &pods[j]
			if p.GetNamespace() != n.GetName() {
				continue
			}
			ns.Pods = append(ns.Pods, Pod{Namespace: p.GetNamespace(), Name: p.GetName(), Lab: p.GetLabels()[guard.LabelLab],
				Phase: str(p.Object, "status", "phase"), Ready: condTrue(p.Object, "Ready"), IP: str(p.Object, "status", "podIP"),
				Subnet: p.GetAnnotations()["ovn.kubernetes.io/logical_switch"]})
		}
		s.LabNamespaces = append(s.LabNamespaces, ns)
	}
	for l := range labs {
		s.Labs = append(s.Labs, l)
	}
	sort.Strings(s.Labs)
	return s
}
