package kube

import (
	"context"
	"fmt"
	"sort"
	"strconv"
	"sync"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/labels"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// Fake is an in-memory Cluster for tests. Apply replaces the whole object (no field
// merging) and adds a defaulted field so dry-run diffs are visible.
type Fake struct {
	mu       sync.Mutex
	objs     map[guard.Ref]*unstructured.Unstructured
	seq      int
	ApplyErr map[string]error // by object name
	Calls    []string
	// PodRun, when set, finishes created Pods immediately: phase, exit code, log.
	PodRun func(pod *unstructured.Unstructured) (string, int64, string)
	logs   map[string]string
}

func NewFake() *Fake {
	return &Fake{objs: map[guard.Ref]*unstructured.Unstructured{}, ApplyErr: map[string]error{}}
}

func key(r guard.Ref) guard.Ref { r.Version = ""; return r }

// Put stores an object as if it already existed in the cluster.
func (f *Fake) Put(o *unstructured.Unstructured) *unstructured.Unstructured {
	f.mu.Lock()
	defer f.mu.Unlock()
	c := o.DeepCopy()
	f.seq++
	if c.GetUID() == "" {
		c.SetUID(typesUID(fmt.Sprintf("uid-%d", f.seq)))
	}
	c.SetResourceVersion(strconv.Itoa(f.seq))
	f.objs[key(guard.RefOf(c))] = c
	return c.DeepCopy()
}

func (f *Fake) Get(_ context.Context, ref guard.Ref) (*unstructured.Unstructured, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if o, ok := f.objs[key(ref)]; ok {
		return o.DeepCopy(), nil
	}
	return nil, nil
}

func (f *Fake) Apply(_ context.Context, obj *unstructured.Unstructured, dryRun bool) (*unstructured.Unstructured, error) {
	f.mu.Lock()
	if err := f.ApplyErr[obj.GetName()]; err != nil {
		f.mu.Unlock()
		return nil, err
	}
	f.Calls = append(f.Calls, fmt.Sprintf("apply dry=%v %s", dryRun, guard.RefOf(obj)))
	k := key(guard.RefOf(obj))
	old := f.objs[k]
	f.mu.Unlock()
	c := obj.DeepCopy()
	_ = unstructured.SetNestedField(c.Object, "defaulted", "metadata", "annotations", "fake/defaulted")
	if old != nil {
		c.SetUID(old.GetUID())
		c.SetResourceVersion(old.GetResourceVersion())
	}
	if dryRun {
		return c, nil
	}
	if f.PodRun != nil && c.GetKind() == "Pod" {
		phase, code, log := f.PodRun(c)
		_ = unstructured.SetNestedField(c.Object, phase, "status", "phase")
		_ = unstructured.SetNestedField(c.Object, "10.10.1.99", "status", "podIP")
		_ = unstructured.SetNestedSlice(c.Object, []interface{}{map[string]interface{}{"name": "probe", "state": map[string]interface{}{"terminated": map[string]interface{}{"exitCode": code}}}}, "status", "containerStatuses")
		f.mu.Lock()
		if f.logs == nil {
			f.logs = map[string]string{}
		}
		f.logs[c.GetNamespace()+"/"+c.GetName()] = log
		f.mu.Unlock()
	}
	return f.Put(c), nil
}

func (f *Fake) Delete(_ context.Context, ref guard.Ref, uid string, dryRun bool) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.Calls = append(f.Calls, fmt.Sprintf("delete dry=%v %s", dryRun, ref))
	o, ok := f.objs[key(ref)]
	if !ok {
		return nil
	}
	if string(o.GetUID()) != uid {
		return fmt.Errorf("precondition failed: UID in precondition: %s, UID in object meta: %s", uid, o.GetUID())
	}
	if !dryRun {
		delete(f.objs, key(ref))
	}
	return nil
}

func (f *Fake) List(_ context.Context, gvk schema.GroupVersionKind, selector string) ([]unstructured.Unstructured, error) {
	sel, err := labels.Parse(selector)
	if err != nil {
		return nil, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []unstructured.Unstructured
	for _, o := range f.objs {
		if o.GroupVersionKind().GroupKind() == gvk.GroupKind() && sel.Matches(labels.Set(o.GetLabels())) {
			out = append(out, *o.DeepCopy())
		}
	}
	sort.Slice(out, func(i, j int) bool { return guard.RefOf(&out[i]).String() < guard.RefOf(&out[j]).String() })
	return out, nil
}

func (f *Fake) Version(context.Context) (string, error) { return "v1.34.13-fake", nil }

func (f *Fake) Logs(_ context.Context, namespace, pod string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if l, ok := f.logs[namespace+"/"+pod]; ok {
		return l, nil
	}
	return "", fmt.Errorf("no log for %s/%s", namespace, pod)
}
