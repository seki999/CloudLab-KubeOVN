package audit

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEntriesPersistAndReloadAfterRestart(t *testing.T) {
	p := filepath.Join(t.TempDir(), "audit.log")
	l, err := Open(p)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range []string{"plan apply", "execute apply start", "execute apply finish"} {
		if err := l.Write(Entry{Action: a, Result: "ok"}); err != nil {
			t.Fatal(err)
		}
	}
	_ = l.Close()
	b, _ := os.ReadFile(p)
	if strings.Count(string(b), "\n") != 3 {
		t.Fatalf("expected 3 JSON lines, got %q", b)
	}
	l2, err := Open(p) // a restart appends, never truncates
	if err != nil {
		t.Fatal(err)
	}
	defer l2.Close()
	r := l2.Recent(10)
	if len(r) != 3 || r[0].Action != "execute apply finish" || r[0].Actor != "console-user" {
		t.Fatalf("reloaded entries: %+v", r)
	}
	_ = l2.Write(Entry{Action: "api start", Result: "ok"})
	b, _ = os.ReadFile(p)
	if strings.Count(string(b), "\n") != 4 {
		t.Fatal("log was not appended")
	}
}
