// Package labs reads the lesson manifests shipped in the repository (labs/NN-slug/manifests).
// Lessons are selected by number only; no path from the request reaches the filesystem.
package labs

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
)

// Lab is one lesson with LIVE manifests.
type Lab struct {
	ID    string   `json:"id"`    // "06"
	Slug  string   `json:"slug"`  // "06-vpc-subnet-design"
	Label string   `json:"label"` // default cloudlab.io/lab value, "lesson06"
	Files []string `json:"files"`
	Setup string   `json:"setup,omitempty"` // extra step the CLI runs after apply
	// Verify is "full" or "partial" when labs/NN-slug/verify.yaml exists (API checks), else "".
	Verify string `json:"verify,omitempty"`
}

var dirRe = regexp.MustCompile(`^(\d{2})-[a-z0-9-]+$`)

// a hint for the list only; labverify.Load parses and validates the spec before it runs
var covRe = regexp.MustCompile(`(?m)^coverage:\s*full\s*$`)

// Find returns lesson id ("6" or "06").
func Find(root, id string) (Lab, error) {
	n, err := strconv.Atoi(id)
	if err != nil || n < 1 || n > 99 {
		return Lab{}, fmt.Errorf("lesson %q is not a lesson number", id)
	}
	want := fmt.Sprintf("%02d", n)
	all, err := List(root)
	if err != nil {
		return Lab{}, err
	}
	for _, l := range all {
		if l.ID == want {
			return l, nil
		}
	}
	return Lab{}, fmt.Errorf("lesson %s has no LIVE manifests", want)
}

// List returns the lessons that have a manifests directory.
func List(root string) ([]Lab, error) {
	if root == "" {
		return []Lab{}, nil
	}
	ents, err := os.ReadDir(root)
	if err != nil {
		return nil, err
	}
	out := []Lab{}
	for _, e := range ents {
		m := dirRe.FindStringSubmatch(e.Name())
		if !e.IsDir() || m == nil {
			continue
		}
		files, _ := filepath.Glob(filepath.Join(root, e.Name(), "manifests", "*.yaml"))
		if len(files) == 0 {
			continue
		}
		sort.Strings(files)
		l := Lab{ID: m[1], Slug: e.Name(), Label: "lesson" + m[1]}
		for _, f := range files {
			l.Files = append(l.Files, filepath.Base(f))
		}
		for _, s := range []string{"setup-peers.sh", "setup-tunnel.sh"} {
			if _, err := os.Stat(filepath.Join(root, e.Name(), s)); err == nil {
				l.Setup = "bash labs/" + e.Name() + "/" + s
			}
		}
		if b, err := os.ReadFile(filepath.Join(root, e.Name(), "verify.yaml")); err == nil {
			l.Verify = "partial"
			if covRe.Match(b) {
				l.Verify = "full"
			}
		}
		out = append(out, l)
	}
	return out, nil
}

// Manifest returns the concatenated manifests of lesson id ("6" or "06").
func Manifest(root, id string) (Lab, []byte, error) {
	l, err := Find(root, id)
	if err != nil {
		return Lab{}, nil, err
	}
	var buf bytes.Buffer
	for _, f := range l.Files {
		b, err := os.ReadFile(filepath.Join(root, l.Slug, "manifests", f))
		if err != nil {
			return Lab{}, nil, err
		}
		buf.Write(b)
		buf.WriteString("\n---\n")
	}
	return l, buf.Bytes(), nil
}
