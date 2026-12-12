// Package server exposes the engine over a small JSON API. There is deliberately no
// endpoint that runs commands: the API can only plan and execute changes to the
// allowlisted lab kinds, and only after the user confirms a plan.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/engine"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/faults"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labs"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labverify"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/probe"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/state"
)

// Version is set at build time.
var Version = "dev"

const maxBody = 1 << 20 // 1 MiB

// Server holds the handlers' dependencies.
type Server struct {
	Engine  *engine.Engine
	Probe   *probe.Runner
	Verify  *labverify.Runner
	Cluster kube.Cluster
	Audit   *audit.Log
	LabsDir string
	Target  string // human description of the cluster connection
	// AllowedHosts are the Host / X-Forwarded-Host values accepted (DNS-rebinding guard).
	AllowedHosts []string
}

// Handler returns the HTTP handler with all middleware.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", s.health)
	mux.HandleFunc("GET /api/v1/state", s.state)
	mux.HandleFunc("GET /api/v1/labs", s.labs)
	mux.HandleFunc("GET /api/v1/faults", s.faults)
	mux.HandleFunc("POST /api/v1/labs/{id}/verify", s.verifyLab)
	mux.HandleFunc("POST /api/v1/plans", s.createPlan)
	mux.HandleFunc("GET /api/v1/plans/{id}", s.getPlan)
	mux.HandleFunc("POST /api/v1/plans/{id}/execute", s.execute)
	mux.HandleFunc("GET /api/v1/executions", s.executions)
	mux.HandleFunc("GET /api/v1/audit", s.audit)
	mux.HandleFunc("POST /api/v1/probes", s.runProbe)
	mux.HandleFunc("GET /api/v1/probes", s.probes)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { fail(w, http.StatusNotFound, "no such endpoint") })
	return s.protect(mux)
}

func hostOnly(h string) string {
	if host, _, err := net.SplitHostPort(h); err == nil {
		return strings.Trim(host, "[]")
	}
	return strings.Trim(h, "[]")
}

func loopbackHost(h string) bool {
	h = hostOnly(h)
	if h == "localhost" {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

func (s *Server) hostAllowed(h string) bool {
	if loopbackHost(h) {
		return true
	}
	for _, a := range s.AllowedHosts {
		if hostOnly(h) == a {
			return true
		}
	}
	return false
}

// protect applies the request-level rules:
//   - Host (and X-Forwarded-Host from the console proxy) must be loopback or allowlisted,
//     so a web page cannot reach the API through DNS rebinding;
//   - a browser Origin, when sent, must be a loopback origin;
//   - state-changing requests need JSON and the X-CloudLab-Request header, which a
//     cross-site form cannot send without a CORS preflight (and no CORS is offered);
//   - bodies are capped.
func (s *Server) protect(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Type", "application/json; charset=utf-8")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")

		if !s.hostAllowed(r.Host) {
			fail(w, http.StatusForbidden, "host not allowed")
			return
		}
		if fh := r.Header.Get("X-Forwarded-Host"); fh != "" && !s.hostAllowed(fh) {
			fail(w, http.StatusForbidden, "forwarded host not allowed")
			return
		}
		if o := r.Header.Get("Origin"); o != "" {
			u, err := url.Parse(o)
			if err != nil || !loopbackHost(u.Host) {
				fail(w, http.StatusForbidden, "cross-origin requests are not allowed")
				return
			}
		}
		if r.Method == http.MethodOptions {
			fail(w, http.StatusForbidden, "CORS is not offered")
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			if r.Header.Get("X-CloudLab-Request") != "1" {
				fail(w, http.StatusForbidden, "missing X-CloudLab-Request header")
				return
			}
			if ct := r.Header.Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
				fail(w, http.StatusUnsupportedMediaType, "Content-Type must be application/json")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, maxBody)
		}
		next.ServeHTTP(w, r)
	})
}

func reply(w http.ResponseWriter, code int, v interface{}) {
	w.WriteHeader(code)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(true)
	_ = enc.Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string, details ...string) {
	body := map[string]interface{}{"error": msg}
	if len(details) > 0 {
		body["details"] = details
	}
	reply(w, code, body)
}

func remote(r *http.Request) string {
	if f := r.Header.Get("X-Real-IP"); f != "" {
		return f + " via " + r.RemoteAddr
	}
	return r.RemoteAddr
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	v, err := s.Cluster.Version(ctx)
	body := map[string]interface{}{"api": "ok", "version": Version, "mode": "LIVE LAB", "target": s.Target}
	if err != nil {
		body["cluster"] = "unreachable"
		body["error"] = err.Error()
		reply(w, http.StatusServiceUnavailable, body)
		return
	}
	body["cluster"] = "ok"
	body["kubernetesVersion"] = v
	reply(w, http.StatusOK, body)
}

func (s *Server) state(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	reply(w, http.StatusOK, state.Read(ctx, s.Cluster))
}

func (s *Server) labs(w http.ResponseWriter, _ *http.Request) {
	l, err := labs.List(s.LabsDir)
	if err != nil {
		fail(w, http.StatusInternalServerError, "cannot read lesson manifests: "+err.Error())
		return
	}
	reply(w, http.StatusOK, l)
}

type planRequest struct {
	Action      string `json:"action"`      // apply | fault | destroy | rollback
	FaultID     string `json:"faultId"`     // fault: "11/sg-db-open"
	LabID       string `json:"labId"`       // apply: lesson number whose manifests to use
	Manifest    string `json:"manifest"`    // apply: YAML from the console (e.g. Terraform Studio)
	Lab         string `json:"lab"`         // cloudlab.io/lab value (apply default label / destroy target)
	ExecutionID string `json:"executionId"` // rollback
}

func decode(r *http.Request, v interface{}) error {
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("invalid JSON body: %w", err)
	}
	return nil
}

func (s *Server) createPlan(w http.ResponseWriter, r *http.Request) {
	var req planRequest
	if err := decode(r, &req); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()
	var (
		p   *engine.Plan
		err error
	)
	switch req.Action {
	case "apply":
		var manifest []byte
		lab, source := req.Lab, "manifest from console"
		switch {
		case req.LabID != "" && req.Manifest != "":
			fail(w, http.StatusBadRequest, "give either labId or manifest, not both")
			return
		case req.LabID != "":
			l, m, lerr := labs.Manifest(s.LabsDir, req.LabID)
			if lerr != nil {
				fail(w, http.StatusBadRequest, lerr.Error())
				return
			}
			manifest, source = m, "labs/"+l.Slug+"/manifests"
			if lab == "" {
				lab = l.Label
			}
		case req.Manifest != "":
			manifest = []byte(req.Manifest)
			if lab == "" {
				fail(w, http.StatusBadRequest, "lab (the cloudlab.io/lab label value) is required with a manifest")
				return
			}
		default:
			fail(w, http.StatusBadRequest, "apply needs labId or manifest")
			return
		}
		objs, perr := guard.Parse(manifest)
		if perr != nil {
			fail(w, http.StatusBadRequest, perr.Error())
			return
		}
		p, err = s.Engine.PlanApply(ctx, objs, lab, source)
	case "fault":
		f, ferr := faults.Find(s.LabsDir, req.FaultID)
		if ferr != nil {
			code := http.StatusBadRequest
			if errors.Is(ferr, faults.ErrNotFound) {
				code = http.StatusNotFound
			}
			fail(w, code, ferr.Error())
			return
		}
		objs, perr := guard.Parse([]byte(f.Manifest))
		if perr != nil {
			fail(w, http.StatusInternalServerError, perr.Error())
			return
		}
		req.Lab = f.Lab
		p, err = s.Engine.PlanApply(ctx, objs, f.Lab, "fault "+f.ID+" ("+f.Source+")")
	case "destroy":
		p, err = s.Engine.PlanDestroy(ctx, req.Lab)
	case "rollback":
		p, err = s.Engine.PlanRollback(ctx, req.ExecutionID)
	default:
		fail(w, http.StatusBadRequest, "action must be apply, fault, destroy or rollback")
		return
	}
	if err != nil {
		var probs guard.Problems
		if errors.As(err, &probs) {
			_ = s.Audit.Write(audit.Entry{Remote: remote(r), Action: "plan " + req.Action, Lab: req.Lab, Result: "denied", Detail: err.Error()})
			fail(w, http.StatusUnprocessableEntity, "the manifest breaks CloudLab safety rules", probs...)
			return
		}
		code := http.StatusBadRequest
		if errors.Is(err, engine.ErrNotFound) {
			code = http.StatusNotFound
		}
		fail(w, code, err.Error())
		return
	}
	_ = s.Audit.Write(audit.Entry{Remote: remote(r), Action: "plan " + p.Action, Lab: p.Lab, PlanID: p.ID, Result: "ok",
		Detail: fmt.Sprintf("create=%d update=%d delete=%d errors=%d source=%s", p.Summary.Create, p.Summary.Update, p.Summary.Delete, p.Summary.Errors, p.Source)})
	reply(w, http.StatusCreated, p)
}

func (s *Server) getPlan(w http.ResponseWriter, r *http.Request) {
	p, err := s.Engine.GetPlan(r.PathValue("id"))
	if err != nil {
		fail(w, http.StatusNotFound, "plan not found (plans live in memory for their TTL)")
		return
	}
	reply(w, http.StatusOK, p)
}

func (s *Server) execute(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Confirm string `json:"confirm"`
	}
	if err := decode(r, &req); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 150*time.Second)
	defer cancel()
	x, err := s.Engine.Execute(ctx, r.PathValue("id"), strings.TrimSpace(req.Confirm), remote(r))
	switch {
	case err == nil:
		reply(w, http.StatusOK, x)
	case x != nil: // executed but not recorded
		reply(w, http.StatusOK, map[string]interface{}{"execution": x, "warning": err.Error()})
	case errors.Is(err, engine.ErrNotFound):
		fail(w, http.StatusNotFound, "plan not found")
	case errors.Is(err, engine.ErrLocked):
		fail(w, http.StatusLocked, err.Error())
	case errors.Is(err, engine.ErrStale), errors.Is(err, engine.ErrNotPending), errors.Is(err, engine.ErrExpired):
		fail(w, http.StatusConflict, err.Error())
	case errors.Is(err, engine.ErrConfirm), errors.Is(err, engine.ErrNotExec):
		fail(w, http.StatusUnprocessableEntity, err.Error())
	default:
		fail(w, http.StatusInternalServerError, err.Error())
	}
}

func (s *Server) executions(w http.ResponseWriter, _ *http.Request) {
	reply(w, http.StatusOK, s.Engine.Executions())
}

func (s *Server) audit(w http.ResponseWriter, r *http.Request) {
	n, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if n <= 0 || n > 200 {
		n = 50
	}
	reply(w, http.StatusOK, s.Audit.Recent(n))
}

func (s *Server) runProbe(w http.ResponseWriter, r *http.Request) {
	if s.Probe == nil {
		fail(w, http.StatusNotImplemented, "probes are not configured")
		return
	}
	var req probe.Request
	if err := decode(r, &req); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	res, err := s.Probe.Run(ctx, req, remote(r))
	switch {
	case err == nil:
		reply(w, http.StatusOK, res)
	case errors.Is(err, probe.ErrBusy):
		fail(w, http.StatusLocked, err.Error())
	default:
		fail(w, http.StatusBadRequest, err.Error())
	}
}

func (s *Server) probes(w http.ResponseWriter, _ *http.Request) {
	if s.Probe == nil {
		reply(w, http.StatusOK, []probe.Result{})
		return
	}
	reply(w, http.StatusOK, s.Probe.Recent())
}

type verifyRequest struct{}

func (s *Server) verifyLab(w http.ResponseWriter, r *http.Request) {
	var req verifyRequest
	if err := decode(r, &req); err != nil {
		fail(w, http.StatusBadRequest, err.Error())
		return
	}
	l, err := labs.Find(s.LabsDir, r.PathValue("id"))
	if err != nil {
		fail(w, http.StatusNotFound, err.Error())
		return
	}
	spec, err := labverify.Load(s.LabsDir, l.Slug)
	switch {
	case errors.Is(err, labverify.ErrNoSpec):
		fail(w, http.StatusNotFound, err.Error())
		return
	case err != nil:
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	if s.Verify == nil {
		fail(w, http.StatusNotImplemented, "lesson checks are not configured")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 170*time.Second)
	defer cancel()
	rep := s.Verify.Run(ctx, l.Label, spec, remote(r))
	verdict := "PASS"
	if !rep.Passed {
		verdict = "FAIL"
	}
	_ = s.Audit.Write(audit.Entry{Remote: remote(r), Action: "verify", Lab: l.Label, Result: "ok", Detail: fmt.Sprintf("%s (%s coverage, %d checks)", verdict, rep.Coverage, len(rep.Checks))})
	reply(w, http.StatusOK, rep)
}

func (s *Server) faults(w http.ResponseWriter, _ *http.Request) {
	l, err := faults.List(s.LabsDir)
	if err != nil {
		fail(w, http.StatusInternalServerError, err.Error())
		return
	}
	reply(w, http.StatusOK, l)
}
