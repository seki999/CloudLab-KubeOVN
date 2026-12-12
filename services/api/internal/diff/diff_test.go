package diff

import (
	"testing"

	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

func TestForReapplyStripsControllerState(t *testing.T) {
	pod := &unstructured.Unstructured{Object: map[string]interface{}{
		"apiVersion": "v1", "kind": "Pod",
		"metadata": map[string]interface{}{
			"name": "p", "namespace": "cl-a", "uid": "u1", "resourceVersion": "9",
			"annotations": map[string]interface{}{
				"ovn.kubernetes.io/allocated":      "true",
				"ovn.kubernetes.io/mac_address":    "00:00:00:00:00:01",
				"ovn.kubernetes.io/logical_switch": "cl-sub",
				"ovn.kubernetes.io/ip_address":     "10.0.0.5",
				"team":                             "blue",
			},
		},
		"spec": map[string]interface{}{
			"nodeName": "cloudlab",
			"volumes":  []interface{}{map[string]interface{}{"name": "kube-api-access-abcde", "projected": map[string]interface{}{}}},
			"containers": []interface{}{map[string]interface{}{"name": "c", "image": "x",
				"volumeMounts": []interface{}{map[string]interface{}{"name": "kube-api-access-abcde", "mountPath": "/var/run/secrets"}}}},
		},
		"status": map[string]interface{}{"phase": "Running"},
	}}
	got := ForReapply(pod)
	a := got.GetAnnotations()
	if a["ovn.kubernetes.io/allocated"] != "" || a["ovn.kubernetes.io/mac_address"] != "" {
		t.Fatalf("controller annotations kept: %v", a)
	}
	if a["ovn.kubernetes.io/logical_switch"] != "cl-sub" || a["ovn.kubernetes.io/ip_address"] != "10.0.0.5" || a["team"] != "blue" {
		t.Fatalf("intent annotations lost: %v", a)
	}
	if got.GetUID() != "" || got.GetResourceVersion() != "" {
		t.Fatal("server metadata kept")
	}
	if _, found, _ := unstructured.NestedFieldNoCopy(got.Object, "status"); found {
		t.Fatal("status kept")
	}
	if _, found, _ := unstructured.NestedFieldNoCopy(got.Object, "spec", "nodeName"); found {
		t.Fatal("nodeName kept")
	}
	if _, found, _ := unstructured.NestedFieldNoCopy(got.Object, "spec", "volumes"); found {
		t.Fatal("token volume kept")
	}
	cs, _, _ := unstructured.NestedSlice(got.Object, "spec", "containers")
	if _, ok := cs[0].(map[string]interface{})["volumeMounts"]; ok {
		t.Fatal("token mount kept")
	}
	if pod.GetUID() != "u1" {
		t.Fatal("input was modified")
	}
}

func TestCompare(t *testing.T) {
	a := &unstructured.Unstructured{Object: map[string]interface{}{"kind": "ConfigMap", "metadata": map[string]interface{}{"name": "c", "resourceVersion": "1"}, "data": map[string]interface{}{"k": "1", "gone": "x"}}}
	b := &unstructured.Unstructured{Object: map[string]interface{}{"kind": "ConfigMap", "metadata": map[string]interface{}{"name": "c", "resourceVersion": "2"}, "data": map[string]interface{}{"k": "2", "new": "y"}}}
	f := Compare(a, b)
	if len(f) != 3 || f[0].Path != "data.gone" || f[0].New != "" || f[1].Path != "data.k" || f[2].Path != "data.new" || f[2].Old != "" {
		t.Fatalf("unexpected diff: %+v", f)
	}
}
