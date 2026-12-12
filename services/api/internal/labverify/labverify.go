// Package labverify runs a lesson's declarative checks (labs/NN-slug/verify.yaml) through the
// LIVE LAB API. The checks read objects and use probe pods; nothing is executed inside existing
// pods. A spec states its coverage: checks that need a shell in a pod or on the host (FRR
// sessions, WireGuard MTU, OVN router tables) stay in `cloudlab lab verify` and are listed in
// notCovered, so a PASS here never claims more than was checked.
package labverify

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/engine"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/probe"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"sigs.k8s.io/yaml"
)

// FileName is the spec next to verify.sh.
const FileName = "verify.yaml"

// Object names an object to read.
type Object struct {
	Group     string `json:"group,omitempty"`
	Version   string `json:"version"`
	Kind      string `json:"kind"`
	Namespace string `json:"namespace,omitempty"`
	Name      string `json:"name"`
}

// Check is one assertion. Exactly one of the typed parts is set.
type Check struct {
	Name string `json:"name"`
	// field: Path (dotted; lists match any element) of Object equals / contains a value
	Field *struct {
		Object   `json:",inline"`
		Path     string `json:"path"`
		Equals   string `json:"equals,omitempty"`
		Contains string `json:"contains,omitempty"`
	} `json:"field,omitempty"`
	// ready: a Pod, Deployment or Subnet becomes ready (waits up to the runner's timeout)
	Ready *Object `json:"ready,omitempty"`
	// podIP: the pod's IP lies in CIDR
	PodIP *struct {
		Namespace string `json:"namespace"`
		Name      string `json:"name"`
		CIDR      string `json:"cidr"`
	} `json:"podIP,omitempty"`
	// endpoints: the Service has at least one ready endpoint address
	Endpoints *struct {
		Namespace string `json:"namespace"`
		Service   string `json:"service"`
	} `json:"endpoints,omitempty"`
	// probe: from a lab pod (namespace/name) to an IPv4 or pod:namespace/name, expect reachable|blocked
	Probe *struct {
		From   string `json:"from"`
		To     string `json:"to"`
		Type   string `json:"type"`
		Port   int    `json:"port,omitempty"`
		Expect string `json:"expect"`
	} `json:"probe,omitempty"`
}

// Spec is a lesson's verify.yaml.
type Spec struct {
	Coverage   string   `json:"coverage"` // full | partial
	NotCovered []string `json:"notCovered,omitempty"`
	Checks     []Check  `json:"checks"`
}

// Outcome of one check.
type Outcome struct {
	Name   string `json:"name"`
	Kind   string `json:"kind"`
	OK     bool   `json:"ok"`
	Detail string `json:"detail"`
}

// Report is shown with a LIVE LAB badge.
type Report struct {
	Lab        string    `json:"lab"`
	Coverage   string    `json:"coverage"`
	NotCovered []string  `json:"notCovered,omitempty"`
	Passed     bool      `json:"passed"`
	Checks     []Outcome `json:"checks"`
	StartedAt  time.Time `json:"startedAt"`
	FinishedAt time.Time `json:"finishedAt"`
}

// ErrNoSpec means the lesson has no API checks (only verify.sh).
var ErrNoSpec = errors.New("this lesson has no API checks; run `cloudlab lab verify` in the VM")

// Load reads and validates labs/<slug>/verify.yaml.
func Load(labsDir, slug string) (*Spec, error) {
	b, err := os.ReadFile(filepath.Join(labsDir, slug, FileName))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNoSpec
	}
	if err != nil {
		return nil, err
	}
	var s Spec
	if err := yaml.UnmarshalStrict(b, &s); err != nil {
		return nil, fmt.Errorf("%s: %w", FileName, err)
	}
	return &s, s.Validate()
}

// Validate rejects specs that could not be run or would overclaim.
func (s *Spec) Validate() error {
	if s.Coverage != "full" && s.Coverage != "partial" {
		return fmt.Errorf("coverage must be full or partial")
	}
	if s.Coverage == "partial" && len(s.NotCovered) == 0 {
		return fmt.Errorf("partial coverage must list what is not covered")
	}
	if len(s.Checks) == 0 {
		return fmt.Errorf("no checks")
	}
	for i, c := range s.Checks {
		n := 0
		for _, set := range []bool{c.Field != nil, c.Ready != nil, c.PodIP != nil, c.Endpoints != nil, c.Probe != nil} {
			if set {
				n++
			}
		}
		if n != 1 || c.Name == "" {
			return fmt.Errorf("check %d: needs a name and exactly one of field, ready, podIP, endpoints, probe", i+1)
		}
		if c.Probe != nil {
			if c.Probe.Expect != "reachable" && c.Probe.Expect != "blocked" {
				return fmt.Errorf("check %q: expect must be reachable or blocked", c.Name)
			}
			if _, _, ok := strings.Cut(c.Probe.From, "/"); !ok {
				return fmt.Errorf("check %q: from must be namespace/pod", c.Name)
			}
		}
		if c.PodIP != nil {
			if _, _, err := net.ParseCIDR(c.PodIP.CIDR); err != nil {
				return fmt.Errorf("check %q: %v", c.Name, err)
			}
		}
		if c.Field != nil && (c.Field.Path == "" || (c.Field.Equals == "") == (c.Field.Contains == "")) {
			return fmt.Errorf("check %q: field needs a path and one of equals / contains", c.Name)
		}
	}
	return nil
}

// Runner runs specs.
type Runner struct {
	C            kube.Cluster
	Probe        *probe.Runner // nil: probe checks fail with a clear reason
	ReadyTimeout time.Duration
	Every        time.Duration
}

func ref(o Object) guard.Ref {
	return guard.Ref{Group: o.Group, Version: o.Version, Kind: o.Kind, Namespace: o.Namespace, Name: o.Name}
}

// Run executes every check (it does not stop at the first failure).
func (r *Runner) Run(ctx context.Context, lab string, s *Spec, remote string) *Report {
	rep := &Report{Lab: lab, Coverage: s.Coverage, NotCovered: s.NotCovered, Passed: true, StartedAt: time.Now().UTC()}
	for _, c := range s.Checks {
		o := r.one(ctx, c, remote)
		o.Name = c.Name
		if !o.OK {
			rep.Passed = false
		}
		rep.Checks = append(rep.Checks, o)
	}
	rep.FinishedAt = time.Now().UTC()
	return rep
}

func (r *Runner) one(ctx context.Context, c Check, remote string) Outcome {
	switch {
	case c.Ready != nil:
		return r.ready(ctx, *c.Ready)
	case c.Field != nil:
		o, err := r.C.Get(ctx, ref(c.Field.Object))
		if err != nil || o == nil {
			return Outcome{Kind: "field", Detail: missing(c.Field.Object, err)}
		}
		vals := values(o.Object, strings.Split(c.Field.Path, "."))
		for _, v := range vals {
			if (c.Field.Equals != "" && v == c.Field.Equals) || (c.Field.Contains != "" && v == c.Field.Contains) {
				return Outcome{Kind: "field", OK: true, Detail: fmt.Sprintf("%s = %s", c.Field.Path, v)}
			}
		}
		want := c.Field.Equals + c.Field.Contains
		return Outcome{Kind: "field", Detail: fmt.Sprintf("%s is %v, want %s", c.Field.Path, vals, want)}
	case c.PodIP != nil:
		ip, err := r.podIP(ctx, c.PodIP.Namespace, c.PodIP.Name)
		if err != nil {
			return Outcome{Kind: "podIP", Detail: err.Error()}
		}
		_, n, _ := net.ParseCIDR(c.PodIP.CIDR)
		if n.Contains(net.ParseIP(ip)) {
			return Outcome{Kind: "podIP", OK: true, Detail: fmt.Sprintf("%s in %s", ip, c.PodIP.CIDR)}
		}
		return Outcome{Kind: "podIP", Detail: fmt.Sprintf("%s not in %s", ip, c.PodIP.CIDR)}
	case c.Endpoints != nil:
		return r.endpoints(ctx, c.Endpoints.Namespace, c.Endpoints.Service)
	case c.Probe != nil:
		return r.probe(ctx, c, remote)
	}
	return Outcome{Detail: "empty check"}
}

func missing(o Object, err error) string {
	if err != nil {
		return err.Error()
	}
	return fmt.Sprintf("%s %s not found", o.Kind, strings.TrimPrefix(o.Namespace+"/"+o.Name, "/"))
}

func (r *Runner) ready(ctx context.Context, obj Object) Outcome {
	deadline := time.Now().Add(r.ReadyTimeout)
	for {
		o, err := r.C.Get(ctx, ref(obj))
		detail := missing(obj, err)
		if err == nil && o != nil {
			ok, why := engine.Ready(o)
			detail = obj.Kind + " " + obj.Name + ": " + why
			if ok {
				return Outcome{Kind: "ready", OK: true, Detail: detail}
			}
		}
		if time.Now().After(deadline) {
			return Outcome{Kind: "ready", Detail: detail}
		}
		select {
		case <-ctx.Done():
			return Outcome{Kind: "ready", Detail: ctx.Err().Error()}
		case <-time.After(r.Every):
		}
	}
}

func (r *Runner) podIP(ctx context.Context, ns, name string) (string, error) {
	o, err := r.C.Get(ctx, guard.Ref{Version: "v1", Kind: "Pod", Namespace: ns, Name: name})
	if err != nil || o == nil {
		return "", errors.New(missing(Object{Kind: "Pod", Namespace: ns, Name: name}, err))
	}
	ip, _, _ := unstructured.NestedString(o.Object, "status", "podIP")
	if ip == "" {
		return "", fmt.Errorf("pod %s/%s has no IP yet", ns, name)
	}
	return ip, nil
}

var gvkSlice = schema.GroupVersionKind{Group: "discovery.k8s.io", Version: "v1", Kind: "EndpointSlice"}

func (r *Runner) endpoints(ctx context.Context, ns, svc string) Outcome {
	deadline := time.Now().Add(r.ReadyTimeout)
	for {
		items, err := r.C.List(ctx, gvkSlice, "kubernetes.io/service-name="+svc)
		var addrs []string
		for _, it := range items {
			if it.GetNamespace() != ns {
				continue
			}
			eps, _, _ := unstructured.NestedSlice(it.Object, "endpoints")
			for _, e := range eps {
				m, _ := e.(map[string]interface{})
				if rd, found, _ := unstructured.NestedBool(m, "conditions", "ready"); found && !rd {
					continue
				}
				a, _, _ := unstructured.NestedStringSlice(m, "addresses")
				addrs = append(addrs, a...)
			}
		}
		if len(addrs) > 0 {
			return Outcome{Kind: "endpoints", OK: true, Detail: fmt.Sprintf("service %s/%s: %s", ns, svc, strings.Join(addrs, ", "))}
		}
		if time.Now().After(deadline) {
			d := fmt.Sprintf("service %s/%s has no ready endpoints", ns, svc)
			if err != nil {
				d += ": " + err.Error()
			}
			return Outcome{Kind: "endpoints", Detail: d}
		}
		select {
		case <-ctx.Done():
			return Outcome{Kind: "endpoints", Detail: ctx.Err().Error()}
		case <-time.After(r.Every):
		}
	}
}

func (r *Runner) probe(ctx context.Context, c Check, remote string) Outcome {
	p := c.Probe
	if r.Probe == nil {
		return Outcome{Kind: "probe", Detail: "probes are not configured on this API"}
	}
	target := p.To
	if rest, ok := strings.CutPrefix(p.To, "pod:"); ok {
		ns, name, _ := strings.Cut(rest, "/")
		ip, err := r.podIP(ctx, ns, name)
		if err != nil {
			return Outcome{Kind: "probe", Detail: err.Error()}
		}
		target = ip
	}
	ns, pod, _ := strings.Cut(p.From, "/")
	res, err := r.Probe.Run(ctx, probe.Request{Namespace: ns, Pod: pod, Type: p.Type, Target: target, Port: p.Port}, remote)
	if err != nil {
		return Outcome{Kind: "probe", Detail: err.Error()}
	}
	want := p.Expect == "reachable"
	got := "reachable"
	if !res.OK {
		got = "blocked"
	}
	return Outcome{Kind: "probe", OK: res.OK == want, Detail: fmt.Sprintf("%s → %s: %s (expected %s) · `%s` exit %d", p.From, target, got, p.Expect, res.Command, res.ExitCode)}
}

// values walks a dotted path; lists fan out to every element. Leaves are rendered as strings.
func values(v interface{}, path []string) []string {
	if len(path) == 0 {
		switch x := v.(type) {
		case nil:
			return nil
		case string:
			return []string{x}
		case []interface{}:
			var out []string
			for _, e := range x {
				out = append(out, values(e, nil)...)
			}
			return out
		default:
			return []string{fmt.Sprint(x)}
		}
	}
	switch x := v.(type) {
	case map[string]interface{}:
		return values(x[path[0]], path[1:])
	case []interface{}:
		var out []string
		for _, e := range x {
			out = append(out, values(e, path)...)
		}
		return out
	}
	return nil
}
