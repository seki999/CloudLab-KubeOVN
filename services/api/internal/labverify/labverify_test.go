package labverify

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labs"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/probe"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

const labsDir = "../../../../labs"

func TestRepositorySpecsAreValidAndHonest(t *testing.T) {
	all, err := labs.List(labsDir)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, l := range all {
		s, err := Load(labsDir, l.Slug)
		if err == ErrNoSpec {
			if l.Verify != "" {
				t.Errorf("%s: list says %q without a spec", l.Slug, l.Verify)
			}
			continue
		}
		if err != nil {
			t.Fatalf("%s: %v", l.Slug, err)
		}
		n++
		if l.Verify != s.Coverage {
			t.Errorf("%s: list says %q, spec says %q", l.Slug, l.Verify, s.Coverage)
		}
		for _, c := range s.Checks {
			for _, ns := range namespaces(c) {
				if !strings.HasPrefix(ns, guard.NamePrefix) {
					t.Errorf("%s: check %q uses namespace %q outside the lab scope", l.Slug, c.Name, ns)
				}
			}
		}
		// a verify.sh that execs into pods for things probes cannot see must not be called full
		sh, _ := os.ReadFile(filepath.Join(labsDir, l.Slug, "verify.sh"))
		for _, cli := range []string{"vtysh", "kubectl ko", "ip netns", "-M do"} {
			if strings.Contains(string(sh), cli) && s.Coverage == "full" {
				t.Errorf("%s: verify.sh uses %q, which the API cannot check; coverage must be partial", l.Slug, cli)
			}
		}
	}
	if n < 5 {
		t.Fatalf("only %d lesson specs found", n)
	}
}

func namespaces(c Check) []string {
	switch {
	case c.Ready != nil:
		if c.Ready.Namespace != "" {
			return []string{c.Ready.Namespace}
		}
	case c.PodIP != nil:
		return []string{c.PodIP.Namespace}
	case c.Endpoints != nil:
		return []string{c.Endpoints.Namespace}
	case c.Probe != nil:
		ns, _, _ := strings.Cut(c.Probe.From, "/")
		out := []string{ns}
		if rest, ok := strings.CutPrefix(c.Probe.To, "pod:"); ok {
			ns2, _, _ := strings.Cut(rest, "/")
			out = append(out, ns2)
		}
		return out
	case c.Field != nil:
		if c.Field.Namespace != "" {
			return []string{c.Field.Namespace}
		}
	}
	return nil
}

func TestValidateRejects(t *testing.T) {
	bad := []string{
		"coverage: everything\nchecks: [{name: a, ready: {version: v1, kind: Pod, name: x}}]",
		"coverage: partial\nchecks: [{name: a, ready: {version: v1, kind: Pod, name: x}}]",
		"coverage: full\nchecks: []",
		"coverage: full\nchecks: [{name: a}]",
		"coverage: full\nchecks: [{name: a, ready: {version: v1, kind: Pod, name: x}, podIP: {namespace: cl-a, name: x, cidr: 10.0.0.0/8}}]",
		"coverage: full\nchecks: [{name: a, probe: {from: cl-a/x, to: 10.0.0.1, type: ping, expect: maybe}}]",
		"coverage: full\nchecks: [{name: a, probe: {from: x, to: 10.0.0.1, type: ping, expect: reachable}}]",
		"coverage: full\nchecks: [{name: a, podIP: {namespace: cl-a, name: x, cidr: nope}}]",
		"coverage: full\nchecks: [{name: a, field: {version: v1, kind: Pod, name: x, path: spec.x}}]",
		"coverage: full\nchecks: [{name: a, shell: 'rm -rf /'}]", // unknown fields rejected
	}
	dir := t.TempDir()
	for i, y := range bad {
		os.MkdirAll(filepath.Join(dir, "l"), 0o755)
		os.WriteFile(filepath.Join(dir, "l", FileName), []byte(y), 0o644)
		if _, err := Load(dir, "l"); err == nil {
			t.Errorf("spec %d accepted: %s", i, y)
		}
	}
}

func put(f *kube.Fake, m map[string]interface{}) { f.Put(&unstructured.Unstructured{Object: m}) }

func pod(ns, name, ip string, ann map[string]interface{}) map[string]interface{} {
	return map[string]interface{}{"apiVersion": "v1", "kind": "Pod",
		"metadata": map[string]interface{}{"name": name, "namespace": ns, "annotations": ann},
		"status": map[string]interface{}{"phase": "Running", "podIP": ip,
			"conditions": []interface{}{map[string]interface{}{"type": "Ready", "status": "True"}}}}
}

func setup(t *testing.T, blockedFrom string) *Runner {
	t.Helper()
	f := kube.NewFake()
	for _, ns := range []string{"cl-aws-public", "cl-aws-private"} {
		put(f, map[string]interface{}{"apiVersion": "v1", "kind": "Namespace", "metadata": map[string]interface{}{"name": ns,
			"labels": map[string]interface{}{guard.LabelManaged: "true", guard.LabelLab: "lesson06"}}})
	}
	put(f, pod("cl-aws-public", "cl-web", "10.10.1.2", map[string]interface{}{"ovn.kubernetes.io/logical_switch": "cl-aws-public"}))
	put(f, pod("cl-aws-private", "cl-app-sg", "10.10.2.3", map[string]interface{}{"ovn.kubernetes.io/logical_switch": "cl-aws-private"}))
	put(f, pod("cl-aws-private", "cl-db", "10.10.2.20", nil))
	put(f, map[string]interface{}{"apiVersion": "kubeovn.io/v1", "kind": "Vpc", "metadata": map[string]interface{}{"name": "cl-aws-tokyo"},
		"spec": map[string]interface{}{"staticRoutes": []interface{}{map[string]interface{}{"cidr": "10.20.0.0/16"}, map[string]interface{}{"cidr": "10.20.2.0/24"}}}})
	put(f, map[string]interface{}{"apiVersion": "discovery.k8s.io/v1", "kind": "EndpointSlice",
		"metadata":  map[string]interface{}{"name": "web-abc", "namespace": "cl-lesson04", "labels": map[string]interface{}{"kubernetes.io/service-name": "web"}},
		"endpoints": []interface{}{map[string]interface{}{"addresses": []interface{}{"10.16.0.50"}, "conditions": map[string]interface{}{"ready": true}}}})
	f.PodRun = func(p *unstructured.Unstructured) (string, int64, string) {
		if p.GetAnnotations()["ovn.kubernetes.io/logical_switch"] == blockedFrom {
			return "Failed", 1, ""
		}
		return "Succeeded", 0, ""
	}
	a, _ := audit.Open("")
	pr := &probe.Runner{C: f, Audit: a, Image: "busybox:1.36", Timeout: time.Second, Every: time.Millisecond}
	return &Runner{C: f, Probe: pr, ReadyTimeout: 10 * time.Millisecond, Every: time.Millisecond}
}

func spec(t *testing.T, y string) *Spec {
	t.Helper()
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "l"), 0o755)
	os.WriteFile(filepath.Join(dir, "l", FileName), []byte(y), 0o644)
	s, err := Load(dir, "l")
	if err != nil {
		t.Fatal(err)
	}
	return s
}

const sgSpec = `coverage: full
checks:
  - name: db ready
    ready: { version: v1, kind: Pod, namespace: cl-aws-private, name: cl-db }
  - name: db in private subnet
    podIP: { namespace: cl-aws-private, name: cl-db, cidr: 10.10.2.0/24 }
  - name: app reaches db
    probe: { from: cl-aws-private/cl-app-sg, to: "pod:cl-aws-private/cl-db", type: tcp, port: 5432, expect: reachable }
  - name: web blocked
    probe: { from: cl-aws-public/cl-web, to: "pod:cl-aws-private/cl-db", type: tcp, port: 5432, expect: blocked }
  - name: route
    field: { group: kubeovn.io, version: v1, kind: Vpc, name: cl-aws-tokyo, path: spec.staticRoutes.cidr, contains: 10.20.2.0/24 }
  - name: endpoints
    endpoints: { namespace: cl-lesson04, service: web }
`

func TestPassWhenTheNetworkBehavesAsTheLessonSays(t *testing.T) {
	r := setup(t, "cl-aws-public") // web tier blocked: correct
	rep := r.Run(context.Background(), "lesson11", spec(t, sgSpec), "t")
	if !rep.Passed {
		t.Fatalf("expected pass: %+v", rep.Checks)
	}
	if !strings.Contains(rep.Checks[3].Detail, "blocked (expected blocked)") || !strings.Contains(rep.Checks[5].Detail, "10.16.0.50") {
		t.Fatalf("details: %+v", rep.Checks)
	}
}

func TestFailWhenTheSecurityGroupDoesNotBlock(t *testing.T) {
	r := setup(t, "none") // everything reachable: the SG is not enforced
	rep := r.Run(context.Background(), "lesson11", spec(t, sgSpec), "t")
	if rep.Passed || rep.Checks[3].OK || !rep.Checks[2].OK {
		t.Fatalf("expected only the blocked check to fail: %+v", rep.Checks)
	}
	if !strings.Contains(rep.Checks[3].Detail, "reachable (expected blocked)") {
		t.Fatal(rep.Checks[3].Detail)
	}
}

func TestMissingObjectsFailWithAReason(t *testing.T) {
	r := setup(t, "")
	s := spec(t, `coverage: full
checks:
  - name: gone
    ready: { version: v1, kind: Pod, namespace: cl-x, name: nope }
  - name: wrong value
    field: { group: kubeovn.io, version: v1, kind: Vpc, name: cl-aws-tokyo, path: spec.staticRoutes.cidr, contains: 10.99.0.0/16 }
  - name: no endpoints
    endpoints: { namespace: cl-x, service: web }
  - name: target missing
    probe: { from: cl-aws-public/cl-web, to: "pod:cl-x/nope", type: tcp, port: 1, expect: reachable }
`)
	rep := r.Run(context.Background(), "x", s, "t")
	if rep.Checks[0].Detail != "Pod cl-x/nope not found" {
		t.Errorf("ready detail: %q", rep.Checks[0].Detail)
	}
	for _, c := range rep.Checks {
		if c.OK || c.Detail == "" {
			t.Errorf("%s: %+v", c.Name, c)
		}
	}
	if rep.Passed {
		t.Fatal("passed")
	}
}

func TestNoProbeRunnerIsAFailureNotAPass(t *testing.T) {
	r := setup(t, "")
	r.Probe = nil
	rep := r.Run(context.Background(), "x", spec(t, sgSpec), "t")
	if rep.Passed || rep.Checks[2].OK {
		t.Fatal("probe check passed without probes")
	}
}
