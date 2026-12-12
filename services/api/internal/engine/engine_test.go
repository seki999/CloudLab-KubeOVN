package engine

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

const manifest = `
apiVersion: v1
kind: Namespace
metadata: { name: cl-app }
---
apiVersion: v1
kind: ConfigMap
metadata: { name: cfg, namespace: cl-app }
data: { mode: blue }
`

func setup(t *testing.T) (*Engine, *kube.Fake, *audit.Log) {
	t.Helper()
	f := kube.NewFake()
	a, _ := audit.Open("")
	e, err := New(f, a, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	e.CheckTimeout, e.CheckEvery = 10*time.Millisecond, time.Millisecond
	return e, f, a
}

func parse(t *testing.T, s string) []*unstructured.Unstructured {
	t.Helper()
	o, err := guard.Parse([]byte(s))
	if err != nil {
		t.Fatal(err)
	}
	return o
}

func TestApplyNeedsConfirmationThenRollsBack(t *testing.T) {
	ctx := context.Background()
	e, f, a := setup(t)
	p, err := e.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	if err != nil {
		t.Fatal(err)
	}
	if !p.Executable || p.Summary.Create != 2 {
		t.Fatalf("plan: %+v", p.Summary)
	}
	if p.Changes[0].Ref.Kind != "Namespace" {
		t.Fatal("namespace must be applied first")
	}
	if !strings.Contains(p.Changes[1].Note, "created by this plan") {
		t.Fatalf("expected note about namespace, got %q", p.Changes[1].Note)
	}
	// nothing changed by planning
	if o, _ := f.Get(ctx, guard.Ref{Version: "v1", Kind: "Namespace", Name: "cl-app"}); o != nil {
		t.Fatal("plan created an object")
	}
	if _, err := e.Execute(ctx, p.ID, "wrong", "t"); !errors.Is(err, ErrConfirm) {
		t.Fatalf("wrong code: %v", err)
	}
	x, err := e.Execute(ctx, p.ID, p.Confirm, "t")
	if err != nil || x.Status != "succeeded" {
		t.Fatalf("execute: %v %+v", err, x)
	}
	if _, err := e.Execute(ctx, p.ID, p.Confirm, "t"); !errors.Is(err, ErrNotPending) {
		t.Fatalf("plan executed twice: %v", err)
	}
	cm, _ := f.Get(ctx, guard.Ref{Version: "v1", Kind: "ConfigMap", Namespace: "cl-app", Name: "cfg"})
	if cm == nil || cm.GetLabels()[guard.LabelManaged] != "true" {
		t.Fatal("configmap not created with ownership label")
	}

	rb, err := e.PlanRollback(ctx, x.ID)
	if err != nil {
		t.Fatal(err)
	}
	if rb.Summary.Delete != 2 || rb.Changes[0].Ref.Kind != "ConfigMap" {
		t.Fatalf("rollback plan: %+v first=%v", rb.Summary, rb.Changes[0].Ref)
	}
	if _, err := e.Execute(ctx, rb.ID, rb.Confirm, "t"); err != nil {
		t.Fatal(err)
	}
	if o, _ := f.Get(ctx, guard.Ref{Version: "v1", Kind: "Namespace", Name: "cl-app"}); o != nil {
		t.Fatal("rollback did not delete")
	}
	if _, err := e.PlanRollback(ctx, x.ID); err == nil {
		t.Fatal("second rollback of the same execution allowed")
	}
	var actions []string
	for _, en := range a.Recent(0) {
		actions = append(actions, en.Action+"/"+en.Result)
	}
	joined := strings.Join(actions, ",")
	for _, want := range []string{"execute apply/denied", "execute apply start/ok", "execute apply finish/ok", "execute rollback finish/ok"} {
		if !strings.Contains(joined, want) {
			t.Errorf("audit missing %q in %s", want, joined)
		}
	}
}

func TestUnmanagedObjectIsNeverTouched(t *testing.T) {
	ctx := context.Background()
	e, f, _ := setup(t)
	ns := &unstructured.Unstructured{}
	ns.SetAPIVersion("v1")
	ns.SetKind("Namespace")
	ns.SetName("cl-app") // same name, but created by someone else (no ownership label)
	f.Put(ns)
	p, err := e.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	if err != nil {
		t.Fatal(err)
	}
	if p.Executable || !strings.Contains(p.Changes[0].Error, "not owned by CloudLab") {
		t.Fatalf("unmanaged namespace not blocked: %+v", p.Changes[0])
	}
}

func TestStalePlanIsRefused(t *testing.T) {
	ctx := context.Background()
	e, f, _ := setup(t)
	p1, _ := e.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	x, err := e.Execute(ctx, p1.ID, p1.Confirm, "t")
	if err != nil {
		t.Fatal(err)
	}
	_ = x
	changed := strings.Replace(manifest, "blue", "green", 1)
	p2, _ := e.PlanApply(ctx, parse(t, changed), "lesson99", "test")
	if p2.Summary.Update != 1 {
		t.Fatalf("expected one update, got %+v", p2.Summary)
	}
	var found bool
	for _, c := range p2.Changes {
		for _, fl := range c.Fields {
			if fl.Path == "data.mode" && fl.Old == `"blue"` && fl.New == `"green"` {
				found = true
			}
		}
	}
	if !found {
		t.Fatalf("diff does not show data.mode blue -> green: %+v", p2.Changes)
	}
	// someone else changes the object after the plan was made
	cm, _ := f.Get(ctx, guard.Ref{Version: "v1", Kind: "ConfigMap", Namespace: "cl-app", Name: "cfg"})
	f.Put(cm)
	if _, err := e.Execute(ctx, p2.ID, p2.Confirm, "t"); !errors.Is(err, ErrStale) {
		t.Fatalf("stale plan executed: %v", err)
	}
}

func TestDestroyByLabelOnly(t *testing.T) {
	ctx := context.Background()
	e, f, _ := setup(t)
	p, _ := e.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	if _, err := e.Execute(ctx, p.ID, p.Confirm, "t"); err != nil {
		t.Fatal(err)
	}
	other := parse(t, "apiVersion: v1\nkind: Namespace\nmetadata: { name: cl-other, labels: { cloudlab.io/managed: \"true\", cloudlab.io/lab: lesson98 } }\n")[0]
	f.Put(other)
	foreign := parse(t, "apiVersion: v1\nkind: Namespace\nmetadata: { name: cl-foreign, labels: { cloudlab.io/lab: lesson99 } }\n")[0]
	f.Put(foreign) // lab label but no managed=true: not ours

	d, err := e.PlanDestroy(ctx, "lesson99")
	if err != nil {
		t.Fatal(err)
	}
	if d.Summary.Delete != 2 {
		t.Fatalf("destroy plan: %+v %+v", d.Summary, d.Changes)
	}
	if _, err := e.Execute(ctx, d.ID, d.Confirm, "t"); err != nil {
		t.Fatal(err)
	}
	for _, n := range []string{"cl-other", "cl-foreign"} {
		if o, _ := f.Get(ctx, guard.Ref{Version: "v1", Kind: "Namespace", Name: n}); o == nil {
			t.Fatalf("%s was deleted", n)
		}
	}
	// destroy can be undone from the snapshots
	x := e.Executions()[0]
	rb, err := e.PlanRollback(ctx, x.ID)
	if err != nil || rb.Summary.Create != 2 {
		t.Fatalf("rollback of destroy: %v %+v", err, rb)
	}
	if rb.Changes[0].Ref.Kind != "Namespace" {
		t.Fatal("namespace must be recreated first")
	}
	if _, err := e.Execute(ctx, rb.ID, rb.Confirm, "t"); err != nil {
		t.Fatal(err)
	}
	if o, _ := f.Get(ctx, guard.Ref{Version: "v1", Kind: "ConfigMap", Namespace: "cl-app", Name: "cfg"}); o == nil {
		t.Fatal("configmap not restored")
	}
}

func TestFailedStepStopsAndIsRecorded(t *testing.T) {
	ctx := context.Background()
	e, f, _ := setup(t)
	f.ApplyErr["cfg"] = nil
	p, _ := e.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	f.ApplyErr["cfg"] = errors.New("admission webhook denied")
	x, err := e.Execute(ctx, p.ID, p.Confirm, "t")
	if err != nil {
		t.Fatal(err)
	}
	if x.Status != "failed" || len(x.Items) != 2 || x.Items[1].Error == "" {
		t.Fatalf("execution: %+v", x)
	}
	// the namespace that was created can be rolled back
	delete(f.ApplyErr, "cfg")
	rb, err := e.PlanRollback(ctx, x.ID)
	if err != nil || rb.Summary.Delete != 1 {
		t.Fatalf("rollback after failure: %v %+v", err, rb.Summary)
	}
}

func TestExecutionsSurviveRestart(t *testing.T) {
	ctx := context.Background()
	f := kube.NewFake()
	a, _ := audit.Open("")
	dir := t.TempDir()
	e1, _ := New(f, a, dir)
	e1.CheckTimeout = time.Millisecond
	p, _ := e1.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	x, err := e1.Execute(ctx, p.ID, p.Confirm, "t")
	if err != nil {
		t.Fatal(err)
	}
	e2, _ := New(f, a, dir)
	if _, err := e2.PlanRollback(ctx, x.ID); err != nil {
		t.Fatalf("rollback after restart: %v", err)
	}
}

func TestOneExecutionAtATime(t *testing.T) {
	e, _, _ := setup(t)
	e.execMu.Lock()
	defer e.execMu.Unlock()
	if _, err := e.Execute(context.Background(), "x", "y", "t"); !errors.Is(err, ErrLocked) {
		t.Fatalf("lock not enforced: %v", err)
	}
}

func TestExpiredPlan(t *testing.T) {
	ctx := context.Background()
	e, _, _ := setup(t)
	e.PlanTTL = -time.Second
	p, _ := e.PlanApply(ctx, parse(t, manifest), "lesson99", "test")
	if _, err := e.Execute(ctx, p.ID, p.Confirm, "t"); !errors.Is(err, ErrExpired) {
		t.Fatalf("expired plan executed: %v", err)
	}
}
