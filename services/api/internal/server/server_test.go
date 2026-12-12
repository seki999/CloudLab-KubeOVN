package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/engine"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/probe"
)

func newServer(t *testing.T) http.Handler {
	t.Helper()
	f := kube.NewFake()
	a, _ := audit.Open("")
	e, _ := engine.New(f, a, "")
	e.CheckTimeout = 0
	pr := &probe.Runner{C: f, Audit: a, Image: "busybox:1.36", Timeout: time.Second, Every: time.Millisecond}
	s := &Server{Engine: e, Probe: pr, Cluster: f, Audit: a, LabsDir: "../../../../labs", Target: "fake", AllowedHosts: []string{"cloudlab-api"}}
	return s.Handler()
}

func do(h http.Handler, method, path, body string, hdr map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Host = "127.0.0.1:8787"
	for k, v := range hdr {
		if k == "Host" {
			r.Host = v
			continue
		}
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

var jsonHdr = map[string]string{"Content-Type": "application/json", "X-CloudLab-Request": "1"}

func TestRequestProtections(t *testing.T) {
	h := newServer(t)
	cases := []struct {
		name, method, path, body string
		hdr                      map[string]string
		want                     int
	}{
		{"health", "GET", "/api/v1/health", "", nil, 200},
		{"dns rebinding host", "GET", "/api/v1/state", "", map[string]string{"Host": "evil.example:8787"}, 403},
		{"rebinding via proxy", "GET", "/api/v1/state", "", map[string]string{"Host": "cloudlab-api", "X-Forwarded-Host": "evil.example:18080"}, 403},
		{"proxy ok", "GET", "/api/v1/health", "", map[string]string{"Host": "cloudlab-api", "X-Forwarded-Host": "127.0.0.1:18080"}, 200},
		{"cross origin", "GET", "/api/v1/state", "", map[string]string{"Origin": "https://evil.example"}, 403},
		{"loopback origin", "GET", "/api/v1/health", "", map[string]string{"Origin": "http://127.0.0.1:18080"}, 200},
		{"no csrf header", "POST", "/api/v1/plans", `{"action":"destroy","lab":"x"}`, map[string]string{"Content-Type": "application/json"}, 403},
		{"form post", "POST", "/api/v1/plans", "action=destroy", map[string]string{"Content-Type": "application/x-www-form-urlencoded", "X-CloudLab-Request": "1"}, 415},
		{"preflight", "OPTIONS", "/api/v1/plans", "", nil, 403},
		{"unknown field", "POST", "/api/v1/plans", `{"action":"destroy","lab":"x","command":"rm -rf /"}`, jsonHdr, 400},
		{"no shell endpoint", "POST", "/api/v1/exec", `{}`, jsonHdr, 404},
		{"bad action", "POST", "/api/v1/plans", `{"action":"run"}`, jsonHdr, 400},
		{"bad lesson id", "POST", "/api/v1/plans", `{"action":"apply","labId":"../../etc"}`, jsonHdr, 400},
		{"unsafe manifest", "POST", "/api/v1/plans", `{"action":"apply","lab":"lesson99","manifest":"apiVersion: v1\nkind: Namespace\nmetadata: {name: kube-system}\n"}`, jsonHdr, 422},
		{"lesson plan", "POST", "/api/v1/plans", `{"action":"apply","labId":"6"}`, jsonHdr, 201},
		{"probe without csrf header", "POST", "/api/v1/probes", `{"namespace":"cl-a","pod":"p","type":"ping","target":"10.0.0.1"}`, map[string]string{"Content-Type": "application/json"}, 403},
		{"probe shell injection", "POST", "/api/v1/probes", `{"namespace":"cl-a","pod":"p","type":"ping","target":"10.0.0.1;id"}`, jsonHdr, 400},
		{"probe unknown field", "POST", "/api/v1/probes", `{"namespace":"cl-a","pod":"p","type":"ping","target":"10.0.0.1","args":["-f"]}`, jsonHdr, 400},
		{"probe history", "GET", "/api/v1/probes", "", nil, 200},
		{"fault list", "GET", "/api/v1/faults", "", nil, 200},
		{"fault plan", "POST", "/api/v1/plans", `{"action":"fault","faultId":"11/sg-db-open"}`, jsonHdr, 201},
		{"fault id is not a path", "POST", "/api/v1/plans", `{"action":"fault","faultId":"../../etc/passwd"}`, jsonHdr, 400},
		{"unknown fault", "POST", "/api/v1/plans", `{"action":"fault","faultId":"11/nope"}`, jsonHdr, 404},
		{"verify without csrf header", "POST", "/api/v1/labs/11/verify", `{}`, map[string]string{"Content-Type": "application/json"}, 403},
		{"verify lesson without api checks", "POST", "/api/v1/labs/18/verify", `{}`, jsonHdr, 404},
		{"verify path is a number only", "POST", "/api/v1/labs/..%2f..%2fetc/verify", `{}`, jsonHdr, 404},
		{"verify not configured", "POST", "/api/v1/labs/11/verify", `{}`, jsonHdr, 501},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			w := do(h, c.method, c.path, c.body, c.hdr)
			if w.Code != c.want {
				t.Fatalf("%s %s: got %d want %d: %s", c.method, c.path, w.Code, c.want, w.Body.String())
			}
		})
	}
}

func TestPlanExecuteFlow(t *testing.T) {
	h := newServer(t)
	w := do(h, "POST", "/api/v1/plans", `{"action":"apply","lab":"lesson99","manifest":"apiVersion: v1\nkind: Namespace\nmetadata: {name: cl-flow}\n"}`, jsonHdr)
	if w.Code != 201 {
		t.Fatal(w.Body.String())
	}
	var p engine.Plan
	_ = json.Unmarshal(w.Body.Bytes(), &p)
	if w := do(h, "POST", "/api/v1/plans/"+p.ID+"/execute", `{"confirm":"nope"}`, jsonHdr); w.Code != 422 {
		t.Fatalf("wrong confirmation accepted: %d", w.Code)
	}
	w = do(h, "POST", "/api/v1/plans/"+p.ID+"/execute", `{"confirm":"`+p.Confirm+`"}`, jsonHdr)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"status":"succeeded"`) {
		t.Fatalf("execute: %d %s", w.Code, w.Body.String())
	}
	if w := do(h, "POST", "/api/v1/plans/"+p.ID+"/execute", `{"confirm":"`+p.Confirm+`"}`, jsonHdr); w.Code != 409 {
		t.Fatalf("replay accepted: %d", w.Code)
	}
	w = do(h, "GET", "/api/v1/audit", "", nil)
	if !strings.Contains(w.Body.String(), "execute apply finish") {
		t.Fatalf("audit: %s", w.Body.String())
	}
	w = do(h, "GET", "/api/v1/state", "", nil)
	if !strings.Contains(w.Body.String(), `"source":"live"`) {
		t.Fatalf("state: %s", w.Body.String())
	}
}

func TestFaultPlansAreMarkedInTheAuditLog(t *testing.T) {
	h := newServer(t)
	w := do(h, "POST", "/api/v1/plans", `{"action":"fault","faultId":"11/sg-db-open"}`, jsonHdr)
	if w.Code != 201 || !strings.Contains(w.Body.String(), `"source":"fault 11/sg-db-open`) {
		t.Fatalf("plan: %d %s", w.Code, w.Body.String())
	}
	if w := do(h, "GET", "/api/v1/audit", "", nil); !strings.Contains(w.Body.String(), "source=fault 11/sg-db-open") {
		t.Fatalf("audit does not say this was a fault: %s", w.Body.String())
	}
}
