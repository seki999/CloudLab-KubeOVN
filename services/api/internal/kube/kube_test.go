package kube

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const kc = `apiVersion: v1
kind: Config
clusters:
- name: c
  cluster: { server: "https://127.0.0.1:6443" }
users:
- name: u
  user: { token: test-token-not-a-secret }
contexts:
- name: cloudlab
  context: { cluster: c, user: u }
- name: prod-admin
  context: { cluster: c, user: u }
current-context: prod-admin
`

func TestOnlyCloudlabContexts(t *testing.T) {
	p := filepath.Join(t.TempDir(), "config")
	if err := os.WriteFile(p, []byte(kc), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, _, err := RestConfig(Config{Kubeconfig: p}); err == nil || !strings.Contains(err.Error(), "refusing kube context \"prod-admin\"") {
		t.Fatalf("current context prod-admin accepted: %v", err)
	}
	if _, _, err := RestConfig(Config{Kubeconfig: p, Context: "prod-admin"}); err == nil {
		t.Fatal("explicit prod context accepted")
	}
	if _, target, err := RestConfig(Config{Kubeconfig: p, Context: "cloudlab"}); err != nil || !strings.Contains(target, "cloudlab") {
		t.Fatalf("cloudlab context refused: %v", err)
	}
}
