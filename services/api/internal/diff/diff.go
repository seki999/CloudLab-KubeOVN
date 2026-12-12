// Package diff computes field-level differences between a live object and the object a
// plan would produce, and cleans objects so they can be re-applied for a rollback.
package diff

import (
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

// Field is one changed field. Old/New are JSON; empty means absent.
type Field struct {
	Path string `json:"path"`
	Old  string `json:"old,omitempty"`
	New  string `json:"new,omitempty"`
}

// noisy metadata the API server maintains itself
var serverMeta = []string{"uid", "resourceVersion", "generation", "creationTimestamp", "managedFields", "selfLink", "deletionTimestamp", "deletionGracePeriodSeconds"}

// ForDisplay returns a deep copy without status and server-maintained metadata.
func ForDisplay(o *unstructured.Unstructured) map[string]interface{} {
	if o == nil {
		return nil
	}
	c := o.DeepCopy().Object
	delete(c, "status")
	for _, f := range serverMeta {
		unstructured.RemoveNestedField(c, "metadata", f)
	}
	unstructured.RemoveNestedField(c, "metadata", "annotations", "kubectl.kubernetes.io/last-applied-configuration")
	if a, found, _ := unstructured.NestedMap(c, "metadata", "annotations"); found && len(a) == 0 {
		unstructured.RemoveNestedField(c, "metadata", "annotations")
	}
	return c
}

// Compare lists the fields that differ between live and desired (both may be nil).
func Compare(live, desired *unstructured.Unstructured) []Field {
	var out []Field
	walk("", ForDisplay(live), ForDisplay(desired), &out)
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out
}

func walk(path string, a, b interface{}, out *[]Field) {
	if reflect.DeepEqual(a, b) {
		return
	}
	am, aok := a.(map[string]interface{})
	bm, bok := b.(map[string]interface{})
	if (aok || a == nil) && (bok || b == nil) && (aok || bok) {
		keys := map[string]bool{}
		for k := range am {
			keys[k] = true
		}
		for k := range bm {
			keys[k] = true
		}
		for k := range keys {
			p := k
			if path != "" {
				p = path + "." + k
			}
			var av, bv interface{}
			if am != nil {
				av = am[k]
			}
			if bm != nil {
				bv = bm[k]
			}
			walk(p, av, bv, out)
		}
		return
	}
	al, alok := a.([]interface{})
	bl, blok := b.([]interface{})
	if alok && blok && len(al) == len(bl) {
		for i := range al {
			walk(fmt.Sprintf("%s[%d]", path, i), al[i], bl[i], out)
		}
		return
	}
	*out = append(*out, Field{Path: path, Old: short(a), New: short(b)})
}

func short(v interface{}) string {
	if v == nil {
		return ""
	}
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprint(v)
	}
	s := string(b)
	if len(s) > 300 {
		s = s[:297] + "..."
	}
	return s
}

// kube-ovn annotations that describe intent; every other ovn.kubernetes.io/* annotation
// is written by the controller (e.g. allocated=true) and must not be replayed.
var keepOvnAnnotations = map[string]bool{
	"ovn.kubernetes.io/logical_switch":  true,
	"ovn.kubernetes.io/ip_address":      true,
	"ovn.kubernetes.io/security_groups": true,
	"ovn.kubernetes.io/port_security":   true,
}

// ForReapply turns a live snapshot into an object that can be created or applied again:
// server metadata, status and controller-written fields are removed.
func ForReapply(o *unstructured.Unstructured) *unstructured.Unstructured {
	c := &unstructured.Unstructured{Object: ForDisplay(o)}
	unstructured.RemoveNestedField(c.Object, "metadata", "ownerReferences")
	unstructured.RemoveNestedField(c.Object, "metadata", "finalizers")
	if a := c.GetAnnotations(); a != nil {
		for k := range a {
			if strings.HasPrefix(k, "ovn.kubernetes.io/") && !keepOvnAnnotations[k] {
				delete(a, k)
			}
		}
		if len(a) == 0 {
			a = nil
		}
		c.SetAnnotations(a)
	}
	switch c.GetKind() {
	case "Pod":
		unstructured.RemoveNestedField(c.Object, "spec", "nodeName")
		stripTokenVolume(c.Object, "spec")
	case "Namespace":
		unstructured.RemoveNestedField(c.Object, "spec", "finalizers")
	case "Service":
		// allocated by the API server; replaying them can collide
		unstructured.RemoveNestedField(c.Object, "spec", "clusterIP")
		unstructured.RemoveNestedField(c.Object, "spec", "clusterIPs")
	}
	return c
}

// stripTokenVolume removes the projected service-account token volume the API server
// injects into every Pod (kube-api-access-*), and its mounts.
func stripTokenVolume(obj map[string]interface{}, fields ...string) {
	spec, found, _ := unstructured.NestedMap(obj, fields...)
	if !found {
		return
	}
	isToken := func(name string) bool { return strings.HasPrefix(name, "kube-api-access-") }
	if vols, ok := spec["volumes"].([]interface{}); ok {
		var keep []interface{}
		for _, v := range vols {
			if m, _ := v.(map[string]interface{}); m != nil {
				if n, _ := m["name"].(string); isToken(n) {
					continue
				}
			}
			keep = append(keep, v)
		}
		if len(keep) == 0 {
			delete(spec, "volumes")
		} else {
			spec["volumes"] = keep
		}
	}
	for _, list := range []string{"initContainers", "containers"} {
		cs, _ := spec[list].([]interface{})
		for _, c := range cs {
			cm, _ := c.(map[string]interface{})
			mounts, _ := cm["volumeMounts"].([]interface{})
			var keep []interface{}
			for _, m := range mounts {
				if mm, _ := m.(map[string]interface{}); mm != nil {
					if n, _ := mm["name"].(string); isToken(n) {
						continue
					}
				}
				keep = append(keep, m)
			}
			if len(keep) == 0 {
				delete(cm, "volumeMounts")
			} else {
				cm["volumeMounts"] = keep
			}
		}
	}
	_ = unstructured.SetNestedMap(obj, spec, fields...)
}
