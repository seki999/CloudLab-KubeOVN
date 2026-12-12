package faults

import (
	"reflect"
	"testing"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labs"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labverify"
)

const labsDir = "../../../../labs"

// Every fault must be a safe, honest variation of objects the lesson already owns.
func TestRepositoryFaults(t *testing.T) {
	all, err := List(labsDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) < 5 {
		t.Fatalf("only %d faults", len(all))
	}
	for _, f := range all {
		objs, err := guard.Parse([]byte(f.Manifest))
		if err != nil {
			t.Fatalf("%s: %v", f.ID, err)
		}
		if err := guard.Prepare(objs, f.Lab); err != nil {
			t.Fatalf("%s: breaks the guard: %v", f.ID, err)
		}
		_, lessonYAML, err := labs.Manifest(labsDir, f.Lesson)
		if err != nil {
			t.Fatal(err)
		}
		lessonObjs, err := guard.Parse(lessonYAML)
		if err != nil {
			t.Fatal(err)
		}
		if err := guard.Prepare(lessonObjs, f.Lab); err != nil {
			t.Fatal(err)
		}
		byRef := map[string]map[string]interface{}{}
		labelsOf := map[string]map[string]string{}
		for _, o := range lessonObjs {
			byRef[guard.RefOf(o).String()] = o.Object
			labelsOf[guard.RefOf(o).String()] = o.GetLabels()
		}
		for _, o := range objs {
			r := guard.RefOf(o).String()
			orig, ok := byRef[r]
			if !ok {
				t.Errorf("%s: %s is not an object of lesson %s (faults may only change the lesson's own objects)", f.ID, r, f.Lesson)
				continue
			}
			if !reflect.DeepEqual(o.GetLabels(), labelsOf[r]) {
				t.Errorf("%s: %s labels %v differ from the lesson's %v", f.ID, r, o.GetLabels(), labelsOf[r])
			}
			if reflect.DeepEqual(o.Object["spec"], orig["spec"]) {
				t.Errorf("%s: %s is identical to the lesson object; the fault changes nothing", f.ID, r)
			}
		}
		spec, err := labverify.Load(labsDir, f.Slug)
		if err != nil {
			t.Fatalf("%s: a fault needs lesson checks to prove it: %v", f.ID, err)
		}
		names := map[string]bool{}
		for _, c := range spec.Checks {
			names[c.Name] = true
		}
		for _, b := range f.Breaks {
			if !names[b] {
				t.Errorf("%s: breaks %q, which is not a check of lesson %s", f.ID, b, f.Lesson)
			}
		}
	}
}

func TestFindTakesIDsNotPaths(t *testing.T) {
	for _, id := range []string{"../etc/passwd", "11/../../x", "11", "11/", "1/sg-db-open", "11/SG", "11/sg_db"} {
		if _, err := Find(labsDir, id); err == nil {
			t.Errorf("accepted %q", id)
		}
	}
	if _, err := Find(labsDir, "11/no-such-fault"); err != ErrNotFound {
		t.Errorf("got %v", err)
	}
	f, err := Find(labsDir, "11/sg-db-open")
	if err != nil || f.Lab != "lesson11" || f.Title.Zh == "" {
		t.Fatalf("%+v %v", f, err)
	}
}
