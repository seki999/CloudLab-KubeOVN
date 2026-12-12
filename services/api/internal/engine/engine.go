// Package engine implements Plan -> confirm -> Execute -> check -> Rollback for lab
// resources. Nothing is changed without a plan the user has seen and confirmed with
// its code; a plan whose objects changed after it was made is refused as stale.
package engine

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/diff"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
)

type Op string

const (
	OpCreate Op = "create"
	OpUpdate Op = "update"
	OpDelete Op = "delete"
	OpNoop   Op = "no-op"
)

// Errors the HTTP layer maps to status codes.
var (
	ErrNotFound   = errors.New("not found")
	ErrLocked     = errors.New("another execution is running (lock held); wait for it to finish")
	ErrConfirm    = errors.New("confirmation code does not match this plan")
	ErrExpired    = errors.New("plan expired; create a new plan")
	ErrStale      = errors.New("plan is stale: the cluster changed after the plan was made; create a new plan")
	ErrNotPending = errors.New("plan was already executed or invalidated")
	ErrNotExec    = errors.New("plan has errors or no changes and cannot be executed")
)

// Change is one planned operation.
type Change struct {
	Ref    guard.Ref    `json:"ref"`
	Op     Op           `json:"op"`
	Fields []diff.Field `json:"fields,omitempty"`
	Note   string       `json:"note,omitempty"`
	Error  string       `json:"error,omitempty"`

	desired *unstructured.Unstructured
	liveRV  string
	liveUID string
}

// Plan is shown to the user before anything changes.
type Plan struct {
	ID          string    `json:"id"`
	Action      string    `json:"action"` // apply | destroy | rollback
	Lab         string    `json:"lab,omitempty"`
	Source      string    `json:"source"`
	RollbackOf  string    `json:"rollbackOf,omitempty"`
	CreatedAt   time.Time `json:"createdAt"`
	ExpiresAt   time.Time `json:"expiresAt"`
	Changes     []Change  `json:"changes"`
	Summary     Summary   `json:"summary"`
	Executable  bool      `json:"executable"`
	Confirm     string    `json:"confirmCode"`
	Status      string    `json:"status"` // pending | executed | stale | failed
	ExecutionID string    `json:"executionId,omitempty"`
}

type Summary struct {
	Create int `json:"create"`
	Update int `json:"update"`
	Delete int `json:"delete"`
	Noop   int `json:"noop"`
	Errors int `json:"errors"`
}

// Item records what one execution did to one object.
type Item struct {
	Ref      guard.Ref              `json:"ref"`
	Op       Op                     `json:"op"`
	Before   map[string]interface{} `json:"before,omitempty"` // snapshot for rollback
	AfterUID string                 `json:"afterUid,omitempty"`
	Error    string                 `json:"error,omitempty"`
}

// Check is a post-execution readiness check.
type Check struct {
	Ref    guard.Ref `json:"ref"`
	OK     bool      `json:"ok"`
	Detail string    `json:"detail"`
}

// Execution is the record of an executed plan.
type Execution struct {
	ID           string    `json:"id"`
	PlanID       string    `json:"planId"`
	Action       string    `json:"action"`
	Lab          string    `json:"lab,omitempty"`
	Source       string    `json:"source"`
	RollbackOf   string    `json:"rollbackOf,omitempty"`
	StartedAt    time.Time `json:"startedAt"`
	FinishedAt   time.Time `json:"finishedAt"`
	Status       string    `json:"status"` // succeeded | failed
	Error        string    `json:"error,omitempty"`
	Items        []Item    `json:"items"`
	Checks       []Check   `json:"checks,omitempty"`
	RolledBackBy string    `json:"rolledBackBy,omitempty"`
}

// Engine is safe for concurrent use; executions are serialized.
type Engine struct {
	C            kube.Cluster
	Audit        *audit.Log
	DataDir      string // executions are persisted here; empty keeps them in memory
	PlanTTL      time.Duration
	CheckTimeout time.Duration
	CheckEvery   time.Duration

	mu     sync.Mutex
	plans  map[string]*Plan
	execs  map[string]*Execution
	execMu sync.Mutex
}

// New creates an engine and loads persisted executions.
func New(c kube.Cluster, a *audit.Log, dataDir string) (*Engine, error) {
	e := &Engine{C: c, Audit: a, DataDir: dataDir, PlanTTL: 15 * time.Minute, CheckTimeout: 60 * time.Second, CheckEvery: 3 * time.Second,
		plans: map[string]*Plan{}, execs: map[string]*Execution{}}
	if dataDir != "" {
		if err := os.MkdirAll(filepath.Join(dataDir, "executions"), 0o750); err != nil {
			return nil, err
		}
		files, _ := filepath.Glob(filepath.Join(dataDir, "executions", "*.json"))
		for _, f := range files {
			b, err := os.ReadFile(f)
			if err != nil {
				continue
			}
			var x Execution
			if json.Unmarshal(b, &x) == nil && x.ID != "" {
				e.execs[x.ID] = &x
			}
		}
	}
	return e, nil
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func managed(o *unstructured.Unstructured) bool {
	l := o.GetLabels()
	_, sys := l[guard.LabelSystem]
	return l[guard.LabelManaged] == "true" && !sys
}

func kindOrder(r guard.Ref) int {
	k, _ := guard.LookupKind(r.GVK())
	return k.Order
}

func (e *Engine) newPlan(action, lab, source string) *Plan {
	now := time.Now().UTC()
	return &Plan{ID: newID(), Action: action, Lab: lab, Source: source, CreatedAt: now, ExpiresAt: now.Add(e.PlanTTL), Status: "pending"}
}

func (e *Engine) finish(p *Plan) *Plan {
	for i := range p.Changes {
		c := &p.Changes[i]
		switch {
		case c.Error != "":
			p.Summary.Errors++
		case c.Op == OpCreate:
			p.Summary.Create++
		case c.Op == OpUpdate:
			p.Summary.Update++
		case c.Op == OpDelete:
			p.Summary.Delete++
		default:
			p.Summary.Noop++
		}
	}
	p.Executable = p.Summary.Errors == 0 && p.Summary.Create+p.Summary.Update+p.Summary.Delete > 0
	h := sha256.New()
	_ = json.NewEncoder(h).Encode(struct {
		ID string
		C  []Change
	}{p.ID, p.Changes})
	p.Confirm = hex.EncodeToString(h.Sum(nil))[:8]
	e.mu.Lock()
	e.plans[p.ID] = p
	for id, old := range e.plans { // forget plans an hour after they expire
		if time.Since(old.ExpiresAt) > time.Hour {
			delete(e.plans, id)
		}
	}
	e.mu.Unlock()
	return p
}

// planUpsert fills c for desired. inPlanNS lists namespaces this plan creates.
func (e *Engine) planUpsert(ctx context.Context, desired *unstructured.Unstructured, inPlanNS map[string]bool) Change {
	ref := guard.RefOf(desired)
	c := Change{Ref: ref, desired: desired}
	live, err := e.C.Get(ctx, ref)
	if err != nil {
		c.Error = err.Error()
		return c
	}
	if live == nil {
		c.Op = OpCreate
		c.Fields = diff.Compare(nil, desired)
		if ns := ref.Namespace; ns != "" {
			nsObj, err := e.C.Get(ctx, guard.Ref{Version: "v1", Kind: "Namespace", Name: ns})
			if err != nil {
				c.Error = err.Error()
				return c
			}
			if nsObj == nil {
				if !inPlanNS[ns] {
					c.Error = fmt.Sprintf("namespace %s does not exist and is not created by this plan", ns)
				} else {
					c.Note = "namespace is created by this plan; the API server validates this object at execution"
				}
				return c
			}
		}
		if _, err := e.C.Apply(ctx, desired, true); err != nil {
			c.Error = "server-side dry run: " + err.Error()
		}
		return c
	}
	c.liveRV, c.liveUID = live.GetResourceVersion(), string(live.GetUID())
	if !managed(live) {
		c.Error = "exists and is not owned by CloudLab (no cloudlab.io/managed=true label); refusing to change it"
		return c
	}
	after, err := e.C.Apply(ctx, desired, true)
	if err != nil {
		c.Error = "server-side dry run: " + err.Error()
		return c
	}
	c.Fields = diff.Compare(live, after)
	if len(c.Fields) == 0 {
		c.Op = OpNoop
	} else {
		c.Op = OpUpdate
	}
	return c
}

// PlanApply plans creating or updating objs. lab is the default cloudlab.io/lab value.
func (e *Engine) PlanApply(ctx context.Context, objs []*unstructured.Unstructured, lab, source string) (*Plan, error) {
	if err := guard.Prepare(objs, lab); err != nil {
		return nil, err
	}
	sort.SliceStable(objs, func(i, j int) bool { return kindOrder(guard.RefOf(objs[i])) < kindOrder(guard.RefOf(objs[j])) })
	inPlanNS := map[string]bool{}
	for _, o := range objs {
		if o.GetKind() == "Namespace" {
			inPlanNS[o.GetName()] = true
		}
	}
	p := e.newPlan("apply", lab, source)
	for _, o := range objs {
		p.Changes = append(p.Changes, e.planUpsert(ctx, o, inPlanNS))
	}
	return e.finish(p), nil
}

// LabSelector selects the objects of one lab, never platform objects.
func LabSelector(lab string) string {
	return fmt.Sprintf("%s=true,%s=%s,%s!=true", guard.LabelManaged, guard.LabelLab, lab, guard.LabelSystem)
}

// PlanDestroy plans deleting every object labelled with lab.
func (e *Engine) PlanDestroy(ctx context.Context, lab string) (*Plan, error) {
	if !guard.ValidLabValue(lab) {
		return nil, fmt.Errorf("lab %q is not a valid label value", lab)
	}
	p := e.newPlan("destroy", lab, "label "+LabSelector(lab))
	kinds := append([]guard.Kind(nil), guard.Allowed...)
	sort.Slice(kinds, func(i, j int) bool { return kinds[i].Order > kinds[j].Order })
	for _, k := range kinds {
		items, err := e.C.List(ctx, k.GVK, LabSelector(lab))
		if err != nil {
			p.Changes = append(p.Changes, Change{Ref: guard.Ref{Group: k.GVK.Group, Version: k.GVK.Version, Kind: k.GVK.Kind, Name: "*"}, Op: OpDelete, Error: "list: " + err.Error()})
			continue
		}
		for i := range items {
			o := &items[i]
			o.SetGroupVersionKind(k.GVK)
			if len(o.GetOwnerReferences()) > 0 {
				continue // removed together with its owner (e.g. Pods of a Deployment)
			}
			c := Change{Ref: guard.RefOf(o), Op: OpDelete, liveRV: o.GetResourceVersion(), liveUID: string(o.GetUID())}
			if k.Namespaced && !strings.HasPrefix(o.GetNamespace(), guard.NamePrefix) || !k.Namespaced && !strings.HasPrefix(o.GetName(), guard.NamePrefix) {
				c.Error = "carries the lab label but is outside the cl-* naming rule; not deleting"
			}
			p.Changes = append(p.Changes, c)
		}
	}
	return e.finish(p), nil
}

// PlanRollback plans undoing execution execID.
func (e *Engine) PlanRollback(ctx context.Context, execID string) (*Plan, error) {
	e.mu.Lock()
	x := e.execs[execID]
	e.mu.Unlock()
	if x == nil {
		return nil, ErrNotFound
	}
	if x.RolledBackBy != "" {
		return nil, fmt.Errorf("execution %s was already rolled back by %s", execID, x.RolledBackBy)
	}
	p := e.newPlan("rollback", x.Lab, "execution "+execID)
	p.RollbackOf = execID
	inPlanNS := map[string]bool{}
	for _, it := range x.Items {
		if it.Op == OpDelete && it.Ref.Kind == "Namespace" && it.Error == "" {
			inPlanNS[it.Ref.Name] = true
		}
	}
	for i := len(x.Items) - 1; i >= 0; i-- {
		it := x.Items[i]
		if it.Error != "" && it.AfterUID == "" && it.Op != OpDelete {
			continue // this step never happened
		}
		switch it.Op {
		case OpCreate:
			live, err := e.C.Get(ctx, it.Ref)
			c := Change{Ref: it.Ref, Op: OpDelete}
			switch {
			case err != nil:
				c.Error = err.Error()
			case live == nil:
				c.Op, c.Note = OpNoop, "already gone"
			case string(live.GetUID()) != it.AfterUID:
				c.Error = "the object was replaced after this execution; not deleting it"
			case !managed(live):
				c.Error = "no longer carries the CloudLab ownership label; not deleting it"
			default:
				c.liveRV, c.liveUID = live.GetResourceVersion(), string(live.GetUID())
			}
			p.Changes = append(p.Changes, c)
		case OpUpdate, OpDelete:
			if it.Before == nil {
				continue
			}
			want := diff.ForReapply(&unstructured.Unstructured{Object: it.Before})
			p.Changes = append(p.Changes, e.planUpsert(ctx, want, inPlanNS))
		}
	}
	// restore in apply order: creates/updates ascending, deletes descending
	sort.SliceStable(p.Changes, func(i, j int) bool { return orderKey(p.Changes[i]) < orderKey(p.Changes[j]) })
	return e.finish(p), nil
}

func orderKey(c Change) int {
	if c.Op == OpDelete {
		return 1000 - kindOrder(c.Ref)
	}
	return kindOrder(c.Ref)
}

// GetPlan returns a plan by id.
func (e *Engine) GetPlan(id string) (*Plan, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if p := e.plans[id]; p != nil {
		return p, nil
	}
	return nil, ErrNotFound
}

// Executions lists executions, newest first.
func (e *Engine) Executions() []*Execution {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := make([]*Execution, 0, len(e.execs))
	for _, x := range e.execs {
		out = append(out, x)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].StartedAt.After(out[j].StartedAt) })
	return out
}

// Execute runs a pending plan after checking the confirmation code and that nothing
// changed since it was planned.
func (e *Engine) Execute(ctx context.Context, planID, confirm, remote string) (*Execution, error) {
	if !e.execMu.TryLock() {
		return nil, ErrLocked
	}
	defer e.execMu.Unlock()
	p, err := e.GetPlan(planID)
	if err != nil {
		return nil, err
	}
	deny := func(err error) (*Execution, error) {
		_ = e.Audit.Write(audit.Entry{Remote: remote, Action: "execute " + p.Action, Lab: p.Lab, PlanID: p.ID, Result: "denied", Detail: err.Error()})
		return nil, err
	}
	switch {
	case p.Status != "pending":
		return deny(ErrNotPending)
	case time.Now().After(p.ExpiresAt):
		return deny(ErrExpired)
	case !p.Executable:
		return deny(ErrNotExec)
	case confirm != p.Confirm:
		return deny(ErrConfirm)
	}

	// stale check: every object must be exactly as planned
	live := map[int]*unstructured.Unstructured{}
	var stale []string
	for i, c := range p.Changes {
		o, err := e.C.Get(ctx, c.Ref)
		if err != nil {
			return nil, err
		}
		switch {
		case c.Op == OpCreate && o != nil:
			stale = append(stale, c.Ref.String()+" now exists")
		case c.Op != OpCreate && o == nil && c.Op != OpNoop:
			stale = append(stale, c.Ref.String()+" no longer exists")
		case o != nil && c.liveRV != "" && o.GetResourceVersion() != c.liveRV:
			stale = append(stale, c.Ref.String()+" changed")
		}
		live[i] = o
	}
	if len(stale) > 0 {
		e.mu.Lock()
		p.Status = "stale"
		e.mu.Unlock()
		return deny(fmt.Errorf("%w (%s)", ErrStale, strings.Join(stale, "; ")))
	}

	var refs []string
	for _, c := range p.Changes {
		if c.Op != OpNoop {
			refs = append(refs, string(c.Op)+" "+c.Ref.String())
		}
	}
	// no change without an audit record
	if err := e.Audit.Write(audit.Entry{Remote: remote, Action: "execute " + p.Action + " start", Lab: p.Lab, PlanID: p.ID, Objects: refs, Result: "ok"}); err != nil {
		return nil, err
	}

	x := &Execution{ID: newID(), PlanID: p.ID, Action: p.Action, Lab: p.Lab, Source: p.Source, RollbackOf: p.RollbackOf, StartedAt: time.Now().UTC(), Status: "succeeded"}
	for i, c := range p.Changes {
		if c.Op == OpNoop {
			continue
		}
		it := Item{Ref: c.Ref, Op: c.Op}
		if o := live[i]; o != nil {
			it.Before = diff.ForDisplay(o)
		}
		switch c.Op {
		case OpCreate, OpUpdate:
			res, err := e.C.Apply(ctx, c.desired, false)
			if err != nil {
				it.Error = err.Error()
			} else {
				it.AfterUID = string(res.GetUID())
			}
		case OpDelete:
			if err := e.C.Delete(ctx, c.Ref, c.liveUID, false); err != nil {
				it.Error = err.Error()
			}
		}
		x.Items = append(x.Items, it)
		if it.Error != "" {
			x.Status, x.Error = "failed", fmt.Sprintf("%s %s: %s (later steps were not run; use rollback to undo the earlier ones)", c.Op, c.Ref, it.Error)
			break
		}
	}
	if x.Status == "succeeded" {
		x.Checks = e.check(ctx, p)
	}
	x.FinishedAt = time.Now().UTC()

	e.mu.Lock()
	p.Status, p.ExecutionID = "executed", x.ID
	if x.Status == "failed" {
		p.Status = "failed"
	}
	e.execs[x.ID] = x
	if orig := e.execs[p.RollbackOf]; orig != nil {
		orig.RolledBackBy = x.ID
		_ = e.persist(orig)
	}
	e.mu.Unlock()
	perr := e.persist(x)

	res := "ok"
	if x.Status == "failed" {
		res = "failed"
	}
	_ = e.Audit.Write(audit.Entry{Remote: remote, Action: "execute " + p.Action + " finish", Lab: p.Lab, PlanID: p.ID, ExecID: x.ID, Objects: refs, Result: res, Detail: x.Error})
	if perr != nil {
		return x, fmt.Errorf("executed, but the record could not be saved (rollback after a restart will not be possible): %w", perr)
	}
	return x, nil
}

func (e *Engine) persist(x *Execution) error {
	if e.DataDir == "" {
		return nil
	}
	b, err := json.MarshalIndent(x, "", "  ")
	if err != nil {
		return err
	}
	dst := filepath.Join(e.DataDir, "executions", x.ID+".json")
	tmp := dst + ".tmp"
	if err := os.WriteFile(tmp, b, 0o640); err != nil {
		return err
	}
	return os.Rename(tmp, dst)
}

// check waits (bounded) until created/updated workloads and subnets report ready.
func (e *Engine) check(ctx context.Context, p *Plan) []Check {
	var todo []guard.Ref
	for _, c := range p.Changes {
		if (c.Op == OpCreate || c.Op == OpUpdate) && (c.Ref.Kind == "Pod" || c.Ref.Kind == "Deployment" || c.Ref.Kind == "Subnet") {
			todo = append(todo, c.Ref)
		}
	}
	if len(todo) == 0 {
		return nil
	}
	deadline := time.Now().Add(e.CheckTimeout)
	out := make([]Check, len(todo))
	for {
		pending := 0
		for i, r := range todo {
			if out[i].OK {
				continue
			}
			o, err := e.C.Get(ctx, r)
			ok, detail := false, ""
			switch {
			case err != nil:
				detail = err.Error()
			case o == nil:
				detail = "not found"
			default:
				ok, detail = Ready(o)
			}
			out[i] = Check{Ref: r, OK: ok, Detail: detail}
			if !ok {
				pending++
			}
		}
		if pending == 0 || time.Now().After(deadline) {
			return out
		}
		select {
		case <-ctx.Done():
			return out
		case <-time.After(e.CheckEvery):
		}
	}
}

func condition(o *unstructured.Unstructured, typ string) (string, bool) {
	conds, _, _ := unstructured.NestedSlice(o.Object, "status", "conditions")
	for _, c := range conds {
		m, _ := c.(map[string]interface{})
		if m["type"] == typ {
			s, _ := m["status"].(string)
			return s, true
		}
	}
	return "", false
}

// Ready reports whether a Pod, Deployment or Subnet is ready, with a short reason.
func Ready(o *unstructured.Unstructured) (bool, string) {
	switch o.GetKind() {
	case "Pod":
		phase, _, _ := unstructured.NestedString(o.Object, "status", "phase")
		ip, _, _ := unstructured.NestedString(o.Object, "status", "podIP")
		if s, _ := condition(o, "Ready"); s == "True" {
			return true, fmt.Sprintf("Running, Ready, IP %s", ip)
		}
		return false, "phase " + phase + ", not Ready"
	case "Deployment":
		want, found, _ := unstructured.NestedInt64(o.Object, "spec", "replicas")
		if !found {
			want = 1
		}
		have, _, _ := unstructured.NestedInt64(o.Object, "status", "availableReplicas")
		return have >= want, fmt.Sprintf("%d/%d replicas available", have, want)
	case "Subnet":
		if s, _ := condition(o, "Ready"); s == "True" {
			return true, "Ready"
		}
		return false, "not Ready yet"
	}
	return true, ""
}
