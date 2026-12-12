// Package faults reads LIVE fault scenarios (labs/NN-slug/faults/<id>.yaml).
//
// A fault is a complete copy of some of a lesson's own objects with one deliberate mistake.
// It is applied through the normal plan → confirmation code → execute path, so it only ever
// touches CloudLab lab objects, is audited, and can be undone by rolling back the execution or
// re-applying the lesson. `breaks` names the lesson checks (verify.yaml) that must fail while
// the fault is active; that claim is proven on the real cluster, not assumed.
package faults

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labs"
	"sigs.k8s.io/yaml"
)

// Text is a translated string.
type Text struct {
	Zh string `json:"zh"`
	En string `json:"en"`
	Ja string `json:"ja"`
}

// Fault is one scenario.
type Fault struct {
	ID       string   `json:"id"`     // "11/sg-db-open"
	Lesson   string   `json:"lesson"` // "11"
	Slug     string   `json:"slug"`   // lesson directory
	Lab      string   `json:"lab"`    // cloudlab.io/lab of the lesson
	Title    Text     `json:"title"`
	Symptom  Text     `json:"symptom"`
	Hint     Text     `json:"hint"`
	Breaks   []string `json:"breaks"`
	Manifest string   `json:"manifest"`
	Source   string   `json:"source"`
}

type file struct {
	Title    Text     `json:"title"`
	Symptom  Text     `json:"symptom"`
	Hint     Text     `json:"hint"`
	Breaks   []string `json:"breaks"`
	Manifest string   `json:"manifest"`
}

var (
	nameRe = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$`)
	idRe   = regexp.MustCompile(`^\d{2}/[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$`)
	// ErrNotFound means no fault has that id.
	ErrNotFound = errors.New("fault not found")
)

func (t Text) complete() bool { return t.Zh != "" && t.En != "" && t.Ja != "" }

// List returns every fault of every LIVE lesson.
func List(labsDir string) ([]Fault, error) {
	all, err := labs.List(labsDir)
	if err != nil {
		return nil, err
	}
	out := []Fault{}
	for _, l := range all {
		files, _ := filepath.Glob(filepath.Join(labsDir, l.Slug, "faults", "*.yaml"))
		sort.Strings(files)
		for _, f := range files {
			name := strings.TrimSuffix(filepath.Base(f), ".yaml")
			if !nameRe.MatchString(name) {
				return nil, fmt.Errorf("%s: bad fault file name", f)
			}
			b, err := os.ReadFile(f)
			if err != nil {
				return nil, err
			}
			var y file
			if err := yaml.UnmarshalStrict(b, &y); err != nil {
				return nil, fmt.Errorf("%s: %w", f, err)
			}
			if !y.Title.complete() || !y.Symptom.complete() || !y.Hint.complete() {
				return nil, fmt.Errorf("%s: title, symptom and hint need zh, en and ja", f)
			}
			if len(y.Breaks) == 0 || strings.TrimSpace(y.Manifest) == "" {
				return nil, fmt.Errorf("%s: breaks and manifest are required", f)
			}
			out = append(out, Fault{
				ID: l.ID + "/" + name, Lesson: l.ID, Slug: l.Slug, Lab: l.Label,
				Title: y.Title, Symptom: y.Symptom, Hint: y.Hint, Breaks: y.Breaks, Manifest: y.Manifest,
				Source: "labs/" + l.Slug + "/faults/" + name + ".yaml",
			})
		}
	}
	return out, nil
}

// Find returns the fault with id "NN/name". The id never becomes a path.
func Find(labsDir, id string) (Fault, error) {
	if !idRe.MatchString(id) {
		return Fault{}, fmt.Errorf("fault id %q must look like 11/sg-db-open", id)
	}
	all, err := List(labsDir)
	if err != nil {
		return Fault{}, err
	}
	for _, f := range all {
		if f.ID == id {
			return f, nil
		}
	}
	return Fault{}, ErrNotFound
}
