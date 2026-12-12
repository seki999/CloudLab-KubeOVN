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
}

var dirRe = regexp.MustCompile(`^(\d{2})-[a-z0-9-]+$`)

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
		out = append(out, l)
	}
	return out, nil
}

// Manifest returns the concatenated manifests of lesson id ("6" or "06").
func Manifest(root, id string) (Lab, []byte, error) {
	n, err := strconv.Atoi(id)
	if err != nil || n < 1 || n > 99 {
		return Lab{}, nil, fmt.Errorf("lesson %q is not a lesson number", id)
	}
	want := fmt.Sprintf("%02d", n)
	all, err := List(root)
	if err != nil {
		return Lab{}, nil, err
	}
	for _, l := range all {
		if l.ID != want {
			continue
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
	return Lab{}, nil, fmt.Errorf("lesson %s has no LIVE manifests", want)
}
