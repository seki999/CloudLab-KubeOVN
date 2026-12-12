// Package audit records every request that reads plans or changes real resources.
// Entries are JSON lines appended to a file (opened O_APPEND; the installer marks it
// append-only with chattr +a) and kept in a small in-memory ring for the console.
package audit

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"sync"
	"time"
)

// Entry is one audit record.
type Entry struct {
	Time    time.Time `json:"time"`
	Actor   string    `json:"actor"`
	Remote  string    `json:"remote,omitempty"`
	Action  string    `json:"action"`
	Lab     string    `json:"lab,omitempty"`
	PlanID  string    `json:"planId,omitempty"`
	ExecID  string    `json:"executionId,omitempty"`
	Objects []string  `json:"objects,omitempty"`
	Result  string    `json:"result"` // ok | denied | failed
	Detail  string    `json:"detail,omitempty"`
}

// Log is safe for concurrent use.
type Log struct {
	mu   sync.Mutex
	f    *os.File
	ring []Entry
	max  int
}

// Open appends to path; an empty path keeps entries in memory and on stdout only.
func Open(path string) (*Log, error) {
	l := &Log{max: 200}
	if path == "" {
		return l, nil
	}
	l.ring = tail(path, l.max) // entries from before a restart stay visible in the console
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o640)
	if err != nil {
		return nil, fmt.Errorf("audit log: %w", err)
	}
	l.f = f
	return l, nil
}

// Write records e. A failure to persist is returned so callers can refuse to continue:
// a change that cannot be audited is not made.
func (l *Log) Write(e Entry) error {
	if e.Time.IsZero() {
		e.Time = time.Now().UTC()
	}
	if e.Actor == "" {
		e.Actor = "console-user"
	}
	b, err := json.Marshal(e)
	if err != nil {
		return err
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	l.ring = append(l.ring, e)
	if len(l.ring) > l.max {
		l.ring = l.ring[len(l.ring)-l.max:]
	}
	fmt.Fprintln(os.Stdout, "audit "+string(b))
	if l.f != nil {
		if _, err := l.f.Write(append(b, '\n')); err != nil {
			return fmt.Errorf("audit log write: %w", err)
		}
	}
	return nil
}

// Recent returns up to n newest entries, newest first.
func (l *Log) Recent(n int) []Entry {
	l.mu.Lock()
	defer l.mu.Unlock()
	if n <= 0 || n > len(l.ring) {
		n = len(l.ring)
	}
	out := make([]Entry, 0, n)
	for i := len(l.ring) - 1; i >= 0 && len(out) < n; i-- {
		out = append(out, l.ring[i])
	}
	return out
}

// Close closes the file.
func (l *Log) Close() error {
	if l.f == nil {
		return nil
	}
	return l.f.Close()
}

// tail reads up to n entries from the end of an existing log (last 512 KiB at most).
func tail(path string, n int) []Entry {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	if st, err := f.Stat(); err == nil && st.Size() > 512*1024 {
		_, _ = f.Seek(st.Size()-512*1024, io.SeekStart)
	}
	b, _ := io.ReadAll(f)
	var out []Entry
	sc := bufio.NewScanner(bytes.NewReader(b))
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		var e Entry
		if json.Unmarshal(sc.Bytes(), &e) == nil && e.Action != "" {
			out = append(out, e)
		}
	}
	if len(out) > n {
		out = out[len(out)-n:]
	}
	return out
}
