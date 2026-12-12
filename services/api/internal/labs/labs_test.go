package labs

import (
	"os"
	"testing"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
)

// The repository's own lesson manifests must pass the same rules as anything else.
func TestEveryLessonManifestPassesTheGuard(t *testing.T) {
	all, err := List("../../../../labs")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) < 7 {
		t.Fatalf("expected at least 7 lessons with manifests, found %d", len(all))
	}
	for _, l := range all {
		_, m, err := Manifest("../../../../labs", l.ID)
		if err != nil {
			t.Fatalf("lesson %s: %v", l.ID, err)
		}
		objs, err := guard.Parse(m)
		if err != nil {
			t.Fatalf("lesson %s: %v", l.ID, err)
		}
		if err := guard.Prepare(objs, l.Label); err != nil {
			t.Errorf("lesson %s breaks the guard: %v", l.ID, err)
		}
	}
}

func TestManifestRejectsNonNumbers(t *testing.T) {
	for _, id := range []string{"../etc", "6/../../", "", "abc", "0", "100"} {
		if _, _, err := Manifest("../../../../labs", id); err == nil {
			t.Errorf("id %q accepted", id)
		}
	}
}

// Terraform Studio output (committed by npm run gen:examples) must pass the guard too.
func TestGeneratedStudioManifestPassesTheGuard(t *testing.T) {
	b, err := os.ReadFile("../../../../infrastructure/kube-ovn/generated/multicloud.yaml")
	if err != nil {
		t.Fatal(err)
	}
	objs, err := guard.Parse(b)
	if err != nil {
		t.Fatal(err)
	}
	if err := guard.Prepare(objs, "studio-test"); err != nil {
		t.Fatalf("generated manifest breaks the guard: %v", err)
	}
}
