package guard

import (
	"strings"
	"testing"
)

const okPod = `
apiVersion: v1
kind: Namespace
metadata: { name: cl-test }
---
apiVersion: v1
kind: Pod
metadata: { name: web, namespace: cl-test }
spec:
  containers:
    - name: c
      image: busybox:1.36
      resources: { limits: { cpu: 100m, memory: 64Mi } }
`

func TestPrepareStampsLabels(t *testing.T) {
	objs, err := Parse([]byte(okPod))
	if err != nil {
		t.Fatal(err)
	}
	if err := Prepare(objs, "lesson99"); err != nil {
		t.Fatal(err)
	}
	for _, o := range objs {
		l := o.GetLabels()
		if l[LabelManaged] != "true" || l[LabelLab] != "lesson99" || l[LabelPartOf] != "cloudlab-kubeovn" {
			t.Fatalf("labels not stamped on %s: %v", o.GetName(), l)
		}
	}
}

func TestPrepareKeepsExistingLabLabel(t *testing.T) {
	objs, _ := Parse([]byte("apiVersion: kubeovn.io/v1\nkind: Vpc\nmetadata: { name: cl-v, labels: { cloudlab.io/lab: lesson06 } }\n"))
	if err := Prepare(objs, "lesson09"); err != nil {
		t.Fatal(err)
	}
	if got := objs[0].GetLabels()[LabelLab]; got != "lesson06" {
		t.Fatalf("lab label = %q", got)
	}
}

func TestPrepareRejects(t *testing.T) {
	cases := map[string]struct{ yaml, want string }{
		"kind":             {"apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nmetadata: { name: cl-x }\n", "not allowed"},
		"secret":           {"apiVersion: v1\nkind: Secret\nmetadata: { name: s, namespace: cl-a }\n", "not allowed"},
		"system namespace": {"apiVersion: v1\nkind: ConfigMap\nmetadata: { name: x, namespace: kube-system }\n", "outside the lab"},
		"no namespace":     {"apiVersion: v1\nkind: ConfigMap\nmetadata: { name: x }\n", "namespace is required"},
		"cluster name":     {"apiVersion: v1\nkind: Namespace\nmetadata: { name: default }\n", "named cl-*"},
		"system label":     {"apiVersion: v1\nkind: Namespace\nmetadata: { name: cl-a, labels: { cloudlab.io/system: \"true\" } }\n", "reserved"},
		"nodeport":         {"apiVersion: v1\nkind: Service\nmetadata: { name: s, namespace: cl-a }\nspec: { type: NodePort }\n", "NodePort is not allowed"},
		"loadbalancer":     {"apiVersion: v1\nkind: Service\nmetadata: { name: s, namespace: cl-a }\nspec: { type: LoadBalancer }\n", "not allowed"},
		"hostNetwork": {`apiVersion: v1
kind: Pod
metadata: { name: p, namespace: cl-a }
spec: { hostNetwork: true, containers: [ { name: c, image: x, resources: { limits: { cpu: 1, memory: 1Mi } } } ] }
`, "hostNetwork"},
		"hostPath": {`apiVersion: v1
kind: Pod
metadata: { name: p, namespace: cl-a }
spec:
  volumes: [ { name: h, hostPath: { path: / } } ]
  containers: [ { name: c, image: x, resources: { limits: { cpu: 1, memory: 1Mi } } } ]
`, "hostPath"},
		"privileged": {`apiVersion: v1
kind: Pod
metadata: { name: p, namespace: cl-a }
spec: { containers: [ { name: c, image: x, securityContext: { privileged: true }, resources: { limits: { cpu: 1, memory: 1Mi } } } ] }
`, "privileged"},
		"capability": {`apiVersion: v1
kind: Pod
metadata: { name: p, namespace: cl-a }
spec: { containers: [ { name: c, image: x, securityContext: { capabilities: { add: [SYS_MODULE] } }, resources: { limits: { cpu: 1, memory: 1Mi } } } ] }
`, "SYS_MODULE"},
		"no limits": {`apiVersion: v1
kind: Pod
metadata: { name: p, namespace: cl-a }
spec: { containers: [ { name: c, image: x } ] }
`, "limits"},
		"init no limits": {`apiVersion: v1
kind: Pod
metadata: { name: p, namespace: cl-a }
spec:
  initContainers: [ { name: i, image: x } ]
  containers: [ { name: c, image: x, resources: { limits: { cpu: 1, memory: 1Mi } } } ]
`, "initContainers[i]"},
		"replicas": {`apiVersion: apps/v1
kind: Deployment
metadata: { name: d, namespace: cl-a }
spec:
  replicas: 50
  template: { spec: { containers: [ { name: c, image: x, resources: { limits: { cpu: 1, memory: 1Mi } } } ] } }
`, "replicas"},
		"bad lab label": {"apiVersion: v1\nkind: Namespace\nmetadata: { name: cl-a, labels: { cloudlab.io/lab: \"Bad Value\" } }\n", "not a valid value"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			objs, err := Parse([]byte(c.yaml))
			if err == nil {
				err = Prepare(objs, "lesson99")
			}
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("want error containing %q, got %v", c.want, err)
			}
		})
	}
}

func TestParseLimits(t *testing.T) {
	if _, err := Parse([]byte("")); err == nil {
		t.Fatal("empty manifest accepted")
	}
	if _, err := Parse([]byte("apiVersion: v1\nkind: List\nitems: []\n")); err == nil {
		t.Fatal("List accepted")
	}
	big := strings.Repeat("#", MaxManifestBytes+1)
	if _, err := Parse([]byte(big)); err == nil {
		t.Fatal("oversized manifest accepted")
	}
	var b strings.Builder
	for i := 0; i <= MaxObjects; i++ {
		b.WriteString("---\napiVersion: v1\nkind: Namespace\nmetadata: { name: cl-x }\n")
	}
	if _, err := Parse([]byte(b.String())); err == nil {
		t.Fatal("too many objects accepted")
	}
}

func TestReplicasCountAgainstPodLimit(t *testing.T) {
	objs, _ := Parse([]byte(`apiVersion: apps/v1
kind: Deployment
metadata: { name: d, namespace: cl-a }
spec:
  replicas: 3
  template: { spec: { containers: [ { name: c, image: x, resources: { limits: { cpu: 1, memory: 1Mi } } } ] } }
`))
	if err := Prepare(objs, "lesson99"); err != nil {
		t.Fatalf("3 replicas rejected: %v", err)
	}
}
