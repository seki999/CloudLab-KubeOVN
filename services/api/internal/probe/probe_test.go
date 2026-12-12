package probe

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func obj(m map[string]interface{}) *unstructured.Unstructured {
	return &unstructured.Unstructured{Object: m}
}

func setup(t *testing.T) (*Runner, *kube.Fake, *[]*unstructured.Unstructured) {
	t.Helper()
	f := kube.NewFake()
	f.Put(obj(map[string]interface{}{"apiVersion": "v1", "kind": "Namespace", "metadata": map[string]interface{}{"name": "cl-web",
		"labels": map[string]interface{}{guard.LabelManaged: "true", guard.LabelLab: "lesson11"}}}))
	f.Put(obj(map[string]interface{}{"apiVersion": "v1", "kind": "Namespace", "metadata": map[string]interface{}{"name": "cl-foreign"}}))
	f.Put(obj(map[string]interface{}{"apiVersion": "v1", "kind": "Pod", "metadata": map[string]interface{}{"name": "web", "namespace": "cl-web",
		"annotations": map[string]interface{}{"ovn.kubernetes.io/logical_switch": "cl-aws-public", "ovn.kubernetes.io/security_groups": "cl-sg-app",
			"ovn.kubernetes.io/port_security": "true", "ovn.kubernetes.io/ip_address": "10.10.1.2", "ovn.kubernetes.io/allocated": "true"}},
		"status": map[string]interface{}{"podIP": "10.10.1.2"}}))
	f.Put(obj(map[string]interface{}{"apiVersion": "v1", "kind": "Pod", "metadata": map[string]interface{}{"name": "x", "namespace": "cl-foreign"}}))
	var created []*unstructured.Unstructured
	f.PodRun = func(p *unstructured.Unstructured) (string, int64, string) {
		created = append(created, p.DeepCopy())
		return "Succeeded", 0, "3 packets transmitted, 3 packets received"
	}
	a, _ := audit.Open("")
	return &Runner{C: f, Audit: a, Image: "busybox:1.36", Timeout: time.Second, Every: time.Millisecond}, f, &created
}

func TestProbeRunsLikeTheSourcePodAndCleansUp(t *testing.T) {
	r, f, created := setup(t)
	res, err := r.Run(context.Background(), Request{Namespace: "cl-web", Pod: "web", Type: "ping", Target: "10.10.2.20"}, "test")
	if err != nil {
		t.Fatal(err)
	}
	if !res.OK || res.ExitCode != 0 || !strings.Contains(res.Output, "3 packets received") || res.Command != "ping -c 3 -W 2 10.10.2.20" {
		t.Fatalf("result: %+v", res)
	}
	if res.SourceIP != "10.10.1.2" || res.Subnet != "cl-aws-public" || res.SecGroups != "cl-sg-app" {
		t.Fatalf("placement not reported: %+v", res)
	}
	p := (*created)[0]
	a := p.GetAnnotations()
	if a["ovn.kubernetes.io/logical_switch"] != "cl-aws-public" || a["ovn.kubernetes.io/security_groups"] != "cl-sg-app" || a["ovn.kubernetes.io/port_security"] != "true" {
		t.Fatalf("probe not placed like the source: %v", a)
	}
	if _, ok := a["ovn.kubernetes.io/ip_address"]; ok {
		t.Fatal("probe must not take the source pod's IP")
	}
	l := p.GetLabels()
	if l[guard.LabelManaged] != "true" || l[guard.LabelLab] != "lesson11" || l[LabelProbe] != "true" {
		t.Fatalf("labels: %v", l)
	}
	c := p.Object["spec"].(map[string]interface{})["containers"].([]interface{})[0].(map[string]interface{})
	if c["image"] != "busybox:1.36" || c["resources"].(map[string]interface{})["limits"] == nil {
		t.Fatal("image or limits missing")
	}
	caps := c["securityContext"].(map[string]interface{})["capabilities"].(map[string]interface{})
	if caps["add"].([]interface{})[0] != "NET_RAW" || caps["drop"].([]interface{})[0] != "ALL" {
		t.Fatalf("capabilities: %v", caps)
	}
	if o, _ := f.Get(context.Background(), guard.RefOf(p)); o != nil {
		t.Fatal("probe pod was not deleted")
	}
	if len(r.Recent()) != 1 {
		t.Fatal("result not kept")
	}
}

func TestCommandsAreFixedArgv(t *testing.T) {
	ok := map[string]Request{
		"nc -w 3 10.10.2.20 5432":              {Type: "tcp", Target: "10.10.2.20", Port: 5432},
		"traceroute -n -q 1 -w 2 -m 8 8.8.8.8": {Type: "traceroute", Target: "8.8.8.8"},
		"ping -c 3 -W 2 10.20.2.10":            {Type: "ping", Target: "10.20.2.10"},
	}
	for want, r := range ok {
		got, err := argv(r)
		if err != nil || strings.Join(got, " ") != want {
			t.Errorf("%+v: got %q, %v", r, got, err)
		}
	}
	bad := []Request{
		{Type: "ping", Target: "10.0.0.1; rm -rf /"},
		{Type: "ping", Target: "$(reboot)"},
		{Type: "ping", Target: "example.com"},
		{Type: "ping", Target: "127.0.0.1"},
		{Type: "ping", Target: "::1"},
		{Type: "ping", Target: "0.0.0.0"},
		{Type: "tcp", Target: "10.0.0.1"},
		{Type: "tcp", Target: "10.0.0.1", Port: 70000},
		{Type: "curl", Target: "10.0.0.1"},
		{Type: "sh", Target: "10.0.0.1"},
	}
	for _, r := range bad {
		if _, err := argv(r); err == nil {
			t.Errorf("accepted %+v", r)
		}
	}
}

func TestSourceMustBeInALabNamespace(t *testing.T) {
	r, _, _ := setup(t)
	ctx := context.Background()
	for _, req := range []Request{
		{Namespace: "kube-system", Pod: "coredns", Type: "ping", Target: "10.0.0.1"},
		{Namespace: "cl-foreign", Pod: "x", Type: "ping", Target: "10.0.0.1"}, // no ownership label
		{Namespace: "cl-web", Pod: "missing", Type: "ping", Target: "10.0.0.1"},
	} {
		if _, err := r.Run(ctx, req, "t"); err == nil {
			t.Errorf("accepted %+v", req)
		}
	}
}

func TestFailedProbeAndTCPOutput(t *testing.T) {
	r, f, _ := setup(t)
	f.PodRun = func(*unstructured.Unstructured) (string, int64, string) { return "Failed", 1, "" }
	res, err := r.Run(context.Background(), Request{Namespace: "cl-web", Pod: "web", Type: "tcp", Target: "10.10.2.20", Port: 5432}, "t")
	if err != nil {
		t.Fatal(err)
	}
	if res.OK || res.ExitCode != 1 || !strings.Contains(res.Output, "failed or timed out") {
		t.Fatalf("result: %+v", res)
	}
}

func TestOneProbeAtATime(t *testing.T) {
	r, _, _ := setup(t)
	r.runMu.Lock()
	defer r.runMu.Unlock()
	if _, err := r.Run(context.Background(), Request{Namespace: "cl-web", Pod: "web", Type: "ping", Target: "10.0.0.1"}, "t"); err != ErrBusy {
		t.Fatalf("got %v", err)
	}
}

func TestCleanupRemovesLeftovers(t *testing.T) {
	r, f, _ := setup(t)
	f.Put(obj(map[string]interface{}{"apiVersion": "v1", "kind": "Pod", "metadata": map[string]interface{}{"name": "cl-probe-old", "namespace": "cl-web",
		"labels": map[string]interface{}{guard.LabelManaged: "true", LabelProbe: "true"}}}))
	if n := r.Cleanup(context.Background()); n != 1 {
		t.Fatalf("cleaned %d", n)
	}
	if o, _ := f.Get(context.Background(), guard.Ref{Version: "v1", Kind: "Pod", Namespace: "cl-web", Name: "web"}); o == nil {
		t.Fatal("cleanup removed a non-probe pod")
	}
}
