// Package guard parses user-supplied manifests and enforces the CloudLab safety rules
// before anything is sent to the cluster. The same rules are enforced a second time by
// the API server itself (ValidatingAdmissionPolicy cloudlab-api-guard), so a bug here
// cannot reach objects outside the lab.
package guard

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	utilyaml "k8s.io/apimachinery/pkg/util/yaml"
)

const (
	LabelManaged = "cloudlab.io/managed"
	LabelLab     = "cloudlab.io/lab"
	LabelSystem  = "cloudlab.io/system"
	LabelPartOf  = "app.kubernetes.io/part-of"

	MaxManifestBytes = 512 * 1024
	MaxObjects       = 60
	MaxPods          = 20
	MaxReplicas      = 5
	// Every lab namespace and every cluster-scoped lab object is named cl-*.
	NamePrefix = "cl-"
)

// Kind describes one resource kind the API may manage.
type Kind struct {
	GVK        schema.GroupVersionKind
	Resource   string // plural, for RBAC / admission policy
	Namespaced bool
	Order      int // apply order; deletes run in reverse
}

// Allowed is the complete allowlist. Anything else is rejected.
var Allowed = []Kind{
	{schema.GroupVersionKind{Version: "v1", Kind: "Namespace"}, "namespaces", false, 0},
	{schema.GroupVersionKind{Group: "kubeovn.io", Version: "v1", Kind: "Vpc"}, "vpcs", false, 10},
	{schema.GroupVersionKind{Group: "kubeovn.io", Version: "v1", Kind: "Subnet"}, "subnets", false, 20},
	{schema.GroupVersionKind{Group: "kubeovn.io", Version: "v1", Kind: "SecurityGroup"}, "security-groups", false, 30},
	{schema.GroupVersionKind{Version: "v1", Kind: "ResourceQuota"}, "resourcequotas", true, 40},
	{schema.GroupVersionKind{Version: "v1", Kind: "LimitRange"}, "limitranges", true, 41},
	{schema.GroupVersionKind{Version: "v1", Kind: "ConfigMap"}, "configmaps", true, 50},
	{schema.GroupVersionKind{Group: "networking.k8s.io", Version: "v1", Kind: "NetworkPolicy"}, "networkpolicies", true, 60},
	{schema.GroupVersionKind{Version: "v1", Kind: "Service"}, "services", true, 70},
	{schema.GroupVersionKind{Group: "apps", Version: "v1", Kind: "Deployment"}, "deployments", true, 80},
	{schema.GroupVersionKind{Version: "v1", Kind: "Pod"}, "pods", true, 90},
}

// LookupKind returns the allowlist entry for gvk.
func LookupKind(gvk schema.GroupVersionKind) (Kind, bool) {
	for _, k := range Allowed {
		if k.GVK == gvk {
			return k, true
		}
	}
	return Kind{}, false
}

var (
	dns1123      = regexp.MustCompile(`^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$`)
	labelValueRe = regexp.MustCompile(`^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$`)
	// capabilities the lessons need inside their own pod network namespace (FRR, WireGuard)
	// and Terraform Studio instance pods (non-root httpd on port 80)
	allowedCaps = map[string]bool{"NET_ADMIN": true, "NET_RAW": true, "SYS_ADMIN": true, "NET_BIND_SERVICE": true}
)

// ValidLabValue reports whether v can be used as a cloudlab.io/lab label value.
func ValidLabValue(v string) bool { return labelValueRe.MatchString(v) }

// Parse splits a multi-document YAML (or JSON) manifest into objects.
func Parse(manifest []byte) ([]*unstructured.Unstructured, error) {
	if len(manifest) > MaxManifestBytes {
		return nil, fmt.Errorf("manifest is %d bytes; the limit is %d", len(manifest), MaxManifestBytes)
	}
	dec := utilyaml.NewYAMLOrJSONDecoder(bytes.NewReader(manifest), 4096)
	var out []*unstructured.Unstructured
	for {
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, fmt.Errorf("document %d: %w", len(out)+1, err)
		}
		t := bytes.TrimSpace(raw)
		if len(t) == 0 || bytes.Equal(t, []byte("null")) || bytes.Equal(t, []byte("{}")) {
			continue // empty document between ---
		}
		// UnmarshalJSON keeps integers as int64, like the API server does.
		u := &unstructured.Unstructured{}
		if err := u.UnmarshalJSON(t); err != nil {
			return nil, fmt.Errorf("document %d: %w", len(out)+1, err)
		}
		if u.IsList() || strings.HasSuffix(u.GetKind(), "List") {
			return nil, fmt.Errorf("document %d: %s is not supported; list the objects as separate documents", len(out)+1, u.GetKind())
		}
		out = append(out, u)
		if len(out) > MaxObjects {
			return nil, fmt.Errorf("more than %d objects", MaxObjects)
		}
	}
	if len(out) == 0 {
		return nil, errors.New("manifest contains no objects")
	}
	return out, nil
}

// Ref names one object.
type Ref struct {
	Group     string `json:"group,omitempty"`
	Version   string `json:"version"`
	Kind      string `json:"kind"`
	Namespace string `json:"namespace,omitempty"`
	Name      string `json:"name"`
}

func (r Ref) String() string {
	k := r.Kind
	if r.Group != "" {
		k += "." + r.Group
	}
	if r.Namespace != "" {
		return fmt.Sprintf("%s %s/%s", k, r.Namespace, r.Name)
	}
	return fmt.Sprintf("%s %s", k, r.Name)
}

func (r Ref) GVK() schema.GroupVersionKind {
	return schema.GroupVersionKind{Group: r.Group, Version: r.Version, Kind: r.Kind}
}

// RefOf returns the reference of obj.
func RefOf(o *unstructured.Unstructured) Ref {
	gvk := o.GroupVersionKind()
	return Ref{Group: gvk.Group, Version: gvk.Version, Kind: gvk.Kind, Namespace: o.GetNamespace(), Name: o.GetName()}
}

// Problems collects validation failures.
type Problems []string

func (p *Problems) add(ref string, format string, a ...interface{}) {
	*p = append(*p, ref+": "+fmt.Sprintf(format, a...))
}

func (p Problems) Error() string { return strings.Join(p, "; ") }

// Prepare validates objs and stamps the ownership labels. defaultLab is used where an
// object has no cloudlab.io/lab label. It returns all problems at once.
func Prepare(objs []*unstructured.Unstructured, defaultLab string) error {
	var probs Problems
	if !ValidLabValue(defaultLab) {
		probs.add("request", "lab %q is not a valid label value", defaultLab)
		return probs
	}
	seen := map[Ref]bool{}
	pods := 0
	for i, o := range objs {
		ref := RefOf(o)
		id := fmt.Sprintf("object %d (%s)", i+1, ref)
		kind, ok := LookupKind(o.GroupVersionKind())
		if !ok {
			probs.add(id, "kind %s is not allowed (allowed: %s)", o.GroupVersionKind().String(), allowedNames())
			continue
		}
		name := o.GetName()
		if o.GetGenerateName() != "" || !dns1123.MatchString(name) {
			probs.add(id, "metadata.name must be a DNS-1123 label (generateName is not supported)")
		}
		if kind.Namespaced {
			ns := o.GetNamespace()
			if ns == "" {
				probs.add(id, "metadata.namespace is required (the API never uses a default namespace)")
			} else if !strings.HasPrefix(ns, NamePrefix) {
				probs.add(id, "namespace %q is outside the lab: lab namespaces start with %q", ns, NamePrefix)
			}
		} else {
			if o.GetNamespace() != "" {
				probs.add(id, "cluster-scoped kind must not set metadata.namespace")
			}
			if !strings.HasPrefix(name, NamePrefix) {
				probs.add(id, "cluster-scoped lab objects must be named %s*", NamePrefix)
			}
		}
		if seen[ref] {
			probs.add(id, "duplicate object")
		}
		seen[ref] = true

		labels := o.GetLabels()
		if labels == nil {
			labels = map[string]string{}
		}
		if _, sys := labels[LabelSystem]; sys {
			probs.add(id, "the %s label is reserved for the platform", LabelSystem)
		}
		if v, ok := labels[LabelLab]; ok && !ValidLabValue(v) {
			probs.add(id, "label %s=%q is not a valid value", LabelLab, v)
		}
		if _, ok := labels[LabelLab]; !ok {
			labels[LabelLab] = defaultLab
		}
		labels[LabelManaged] = "true"
		if _, ok := labels[LabelPartOf]; !ok {
			labels[LabelPartOf] = "cloudlab-kubeovn"
		}
		o.SetLabels(labels)
		if len(o.GetFinalizers()) > 0 {
			probs.add(id, "finalizers are not allowed")
		}
		if len(o.GetOwnerReferences()) > 0 {
			probs.add(id, "ownerReferences are not allowed")
		}
		for _, f := range []string{"status"} {
			delete(o.Object, f)
		}
		unstructured.RemoveNestedField(o.Object, "metadata", "resourceVersion")
		unstructured.RemoveNestedField(o.Object, "metadata", "uid")
		unstructured.RemoveNestedField(o.Object, "metadata", "managedFields")
		unstructured.RemoveNestedField(o.Object, "metadata", "creationTimestamp")

		switch kind.GVK.Kind {
		case "Pod":
			pods++
			spec, _, _ := unstructured.NestedMap(o.Object, "spec")
			checkPodSpec(&probs, id, "spec", spec)
		case "Deployment":
			r, found, _ := unstructured.NestedInt64(o.Object, "spec", "replicas")
			if !found {
				r = 1
			}
			if r < 0 || r > MaxReplicas {
				probs.add(id, "spec.replicas must be between 0 and %d", MaxReplicas)
			}
			pods += int(r)
			spec, _, _ := unstructured.NestedMap(o.Object, "spec", "template", "spec")
			checkPodSpec(&probs, id, "spec.template.spec", spec)
		case "Service":
			t, _, _ := unstructured.NestedString(o.Object, "spec", "type")
			if t != "" && t != "ClusterIP" {
				probs.add(id, "Service type %s is not allowed: lab services stay inside the cluster (ClusterIP)", t)
			}
			if ips, found, _ := unstructured.NestedStringSlice(o.Object, "spec", "externalIPs"); found && len(ips) > 0 {
				probs.add(id, "spec.externalIPs is not allowed")
			}
		}
	}
	if pods > MaxPods {
		probs.add("request", "%d pods requested; the limit per plan is %d", pods, MaxPods)
	}
	if len(probs) > 0 {
		return probs
	}
	return nil
}

func allowedNames() string {
	n := make([]string, 0, len(Allowed))
	for _, k := range Allowed {
		n = append(n, k.GVK.Kind)
	}
	return strings.Join(n, ", ")
}

func checkPodSpec(probs *Problems, id, path string, spec map[string]interface{}) {
	if spec == nil {
		probs.add(id, "%s is missing", path)
		return
	}
	for _, f := range []string{"hostNetwork", "hostPID", "hostIPC"} {
		if v, _ := spec[f].(bool); v {
			probs.add(id, "%s.%s is not allowed: fault injection and experiments must not touch the host", path, f)
		}
	}
	if v, _ := spec["nodeName"].(string); v != "" {
		probs.add(id, "%s.nodeName is not allowed", path)
	}
	if sa, _ := spec["serviceAccountName"].(string); sa != "" && sa != "default" {
		probs.add(id, "%s.serviceAccountName must be empty or default", path)
	}
	if vols, ok := spec["volumes"].([]interface{}); ok {
		for _, v := range vols {
			vm, _ := v.(map[string]interface{})
			for k := range vm {
				if k == "name" || k == "emptyDir" || k == "configMap" {
					continue
				}
				probs.add(id, "%s.volumes: volume type %q is not allowed (emptyDir and configMap only)", path, k)
			}
		}
	}
	for _, list := range []string{"initContainers", "containers"} {
		cs, _ := spec[list].([]interface{})
		if list == "containers" && len(cs) == 0 {
			probs.add(id, "%s.containers is empty", path)
		}
		for _, c := range cs {
			cm, _ := c.(map[string]interface{})
			cname, _ := cm["name"].(string)
			cp := fmt.Sprintf("%s.%s[%s]", path, list, cname)
			lim, _, _ := unstructured.NestedMap(cm, "resources", "limits")
			if lim["cpu"] == nil || lim["memory"] == nil {
				probs.add(id, "%s.resources.limits.cpu and .memory are required", cp)
			}
			if p, _, _ := unstructured.NestedBool(cm, "securityContext", "privileged"); p {
				probs.add(id, "%s: privileged containers are not allowed", cp)
			}
			adds, _, _ := unstructured.NestedStringSlice(cm, "securityContext", "capabilities", "add")
			for _, a := range adds {
				if !allowedCaps[strings.TrimPrefix(strings.ToUpper(a), "CAP_")] {
					probs.add(id, "%s: capability %s is not allowed (NET_ADMIN, NET_RAW, NET_BIND_SERVICE, SYS_ADMIN only)", cp, a)
				}
			}
			if ports, ok := cm["ports"].([]interface{}); ok {
				for _, p := range ports {
					pm, _ := p.(map[string]interface{})
					if pm["hostPort"] != nil {
						probs.add(id, "%s: hostPort is not allowed", cp)
					}
				}
			}
		}
	}
}
