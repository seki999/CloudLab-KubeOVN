// Package probe runs predefined network diagnostics from inside the lab network.
//
// There is no command execution and no pods/exec: for each probe the API creates a
// short-lived Pod from a fixed template in the source pod's namespace, attached to the
// same Kube-OVN logical switch and security groups as the source pod, reads its log
// and deletes it. Only the probe type, a validated IPv4 address and a port number come
// from the request; they are passed as separate argv elements, never through a shell.
package probe

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
)

// LabelProbe marks probe pods (they are deleted right after use).
const LabelProbe = "cloudlab.io/probe"

// Request is what the console may ask for.
type Request struct {
	Namespace string `json:"namespace"`
	Pod       string `json:"pod"`
	Type      string `json:"type"` // ping | tcp | traceroute
	Target    string `json:"target"`
	Port      int    `json:"port,omitempty"`
}

// Result is shown with a LIVE LAB badge.
type Result struct {
	ID         string    `json:"id"`
	Type       string    `json:"type"`
	Source     string    `json:"source"` // namespace/pod the probe stands in for
	SourceIP   string    `json:"sourceIP"`
	ProbeIP    string    `json:"probeIP"`
	Subnet     string    `json:"subnet,omitempty"`
	SecGroups  string    `json:"securityGroups,omitempty"`
	Target     string    `json:"target"`
	Port       int       `json:"port,omitempty"`
	Command    string    `json:"command"`
	OK         bool      `json:"ok"`
	ExitCode   int64     `json:"exitCode"`
	Output     string    `json:"output"`
	Note       string    `json:"note,omitempty"`
	StartedAt  time.Time `json:"startedAt"`
	FinishedAt time.Time `json:"finishedAt"`
}

// Runner runs one probe at a time.
type Runner struct {
	C       kube.Cluster
	Audit   *audit.Log
	Image   string        // pinned in infrastructure/versions.env (PROBE_IMAGE)
	Timeout time.Duration // whole probe, including pod start
	Every   time.Duration

	mu     sync.Mutex
	runMu  sync.Mutex
	recent []Result
}

// ErrBusy means another probe is running.
var ErrBusy = errors.New("another probe is running; try again in a few seconds")

// argv builds the fixed command for a validated request.
func argv(r Request) ([]string, error) {
	ip := net.ParseIP(r.Target)
	if ip == nil || ip.To4() == nil {
		return nil, fmt.Errorf("target must be an IPv4 address, got %q", r.Target)
	}
	if ip.IsLoopback() || ip.IsUnspecified() || ip.IsMulticast() || ip.Equal(net.IPv4bcast) {
		return nil, fmt.Errorf("target %s is not a useful probe destination", r.Target)
	}
	t := ip.To4().String()
	switch r.Type {
	case "ping":
		return []string{"ping", "-c", "3", "-W", "2", t}, nil
	case "traceroute":
		return []string{"traceroute", "-n", "-q", "1", "-w", "2", "-m", "8", t}, nil
	case "tcp":
		if r.Port < 1 || r.Port > 65535 {
			return nil, fmt.Errorf("tcp probe needs a port between 1 and 65535")
		}
		return []string{"nc", "-w", "3", t, strconv.Itoa(r.Port)}, nil
	}
	return nil, fmt.Errorf("probe type must be ping, tcp or traceroute")
}

func newID() string {
	b := make([]byte, 4)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// kube-ovn annotations that place the probe like the source pod
var placement = []string{"ovn.kubernetes.io/logical_switch", "ovn.kubernetes.io/security_groups", "ovn.kubernetes.io/port_security"}

func (p *Runner) podFor(id string, src, ns *unstructured.Unstructured, cmd []string) *unstructured.Unstructured {
	ann := map[string]interface{}{}
	for _, k := range placement {
		if v, ok := src.GetAnnotations()[k]; ok {
			ann[k] = v
		}
	}
	lab := ns.GetLabels()[guard.LabelLab]
	if lab == "" {
		lab = "probe"
	}
	args := make([]interface{}, len(cmd))
	for i, a := range cmd {
		args[i] = a
	}
	return &unstructured.Unstructured{Object: map[string]interface{}{
		"apiVersion": "v1",
		"kind":       "Pod",
		"metadata": map[string]interface{}{
			"name":        "cl-probe-" + id,
			"namespace":   src.GetNamespace(),
			"labels":      map[string]interface{}{guard.LabelManaged: "true", guard.LabelLab: lab, guard.LabelPartOf: "cloudlab-kubeovn", LabelProbe: "true"},
			"annotations": ann,
		},
		"spec": map[string]interface{}{
			"restartPolicy":                 "Never",
			"activeDeadlineSeconds":         int64(40),
			"terminationGracePeriodSeconds": int64(0),
			"automountServiceAccountToken":  false,
			"enableServiceLinks":            false,
			"containers": []interface{}{map[string]interface{}{
				"name":    "probe",
				"image":   p.Image,
				"command": args,
				"resources": map[string]interface{}{
					"requests": map[string]interface{}{"cpu": "10m", "memory": "8Mi"},
					"limits":   map[string]interface{}{"cpu": "100m", "memory": "32Mi"},
				},
				// root inside the pod only for raw ICMP sockets; every other capability dropped
				"securityContext": map[string]interface{}{
					"runAsUser": int64(0), "runAsNonRoot": false, "allowPrivilegeEscalation": false, "readOnlyRootFilesystem": true,
					"capabilities": map[string]interface{}{"drop": []interface{}{"ALL"}, "add": []interface{}{"NET_RAW"}},
				},
			}},
		},
	}}
}

func exitCode(pod *unstructured.Unstructured) (int64, bool) {
	cs, _, _ := unstructured.NestedSlice(pod.Object, "status", "containerStatuses")
	for _, c := range cs {
		m, _ := c.(map[string]interface{})
		if code, found, _ := unstructured.NestedInt64(m, "state", "terminated", "exitCode"); found {
			return code, true
		}
	}
	return 0, false
}

// Run executes one probe.
func (p *Runner) Run(ctx context.Context, r Request, remote string) (*Result, error) {
	cmd, err := argv(r)
	if err != nil {
		return nil, err
	}
	if !strings.HasPrefix(r.Namespace, guard.NamePrefix) || r.Pod == "" {
		return nil, fmt.Errorf("source must be a pod in a %s* lab namespace", guard.NamePrefix)
	}
	if !p.runMu.TryLock() {
		return nil, ErrBusy
	}
	defer p.runMu.Unlock()

	ns, err := p.C.Get(ctx, guard.Ref{Version: "v1", Kind: "Namespace", Name: r.Namespace})
	if err != nil {
		return nil, err
	}
	if ns == nil || ns.GetLabels()[guard.LabelManaged] != "true" || ns.GetLabels()[guard.LabelSystem] != "" {
		return nil, fmt.Errorf("namespace %s is not a CloudLab lab namespace", r.Namespace)
	}
	src, err := p.C.Get(ctx, guard.Ref{Version: "v1", Kind: "Pod", Namespace: r.Namespace, Name: r.Pod})
	if err != nil {
		return nil, err
	}
	if src == nil {
		return nil, fmt.Errorf("pod %s/%s not found", r.Namespace, r.Pod)
	}
	if src.GetLabels()[LabelProbe] != "" {
		return nil, errors.New("a probe pod cannot be a probe source")
	}

	id := newID()
	res := &Result{ID: id, Type: r.Type, Source: r.Namespace + "/" + r.Pod, Target: r.Target, Port: r.Port, Command: strings.Join(cmd, " "), StartedAt: time.Now().UTC()}
	res.SourceIP, _, _ = unstructured.NestedString(src.Object, "status", "podIP")
	res.Subnet = src.GetAnnotations()["ovn.kubernetes.io/logical_switch"]
	res.SecGroups = src.GetAnnotations()["ovn.kubernetes.io/security_groups"]
	pod := p.podFor(id, src, ns, cmd)
	if err := p.Audit.Write(audit.Entry{Remote: remote, Action: "probe " + r.Type, Lab: ns.GetLabels()[guard.LabelLab], Objects: []string{res.Source + " -> " + r.Target + portSuffix(r.Port)}, Result: "ok", Detail: "start " + pod.GetName()}); err != nil {
		return nil, err
	}

	created, err := p.C.Apply(ctx, pod, false)
	if err != nil {
		return nil, fmt.Errorf("cannot start the probe pod (namespace quota full?): %w", err)
	}
	ref := guard.RefOf(pod)
	defer func() { // always remove the probe pod, even if the request was cancelled
		dctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_ = p.C.Delete(dctx, ref, string(created.GetUID()), false)
	}()

	deadline := time.Now().Add(p.Timeout)
	var live *unstructured.Unstructured
	for {
		live, err = p.C.Get(ctx, ref)
		if err != nil {
			return nil, err
		}
		phase := ""
		if live != nil {
			phase, _, _ = unstructured.NestedString(live.Object, "status", "phase")
		}
		if phase == "Succeeded" || phase == "Failed" {
			break
		}
		if time.Now().After(deadline) {
			res.Note = "probe pod did not finish in time (phase " + phase + ")"
			break
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(p.Every):
		}
	}
	if live != nil {
		res.ProbeIP, _, _ = unstructured.NestedString(live.Object, "status", "podIP")
		if code, ok := exitCode(live); ok {
			res.ExitCode = code
			res.OK = code == 0
		} else {
			res.ExitCode = -1
		}
	}
	if out, err := p.C.Logs(ctx, r.Namespace, pod.GetName()); err == nil {
		res.Output = out
	} else if res.Note == "" {
		res.Note = "log not available: " + err.Error()
	}
	if r.Type == "tcp" && res.Output == "" {
		if res.OK {
			res.Output = fmt.Sprintf("TCP connection to %s:%d established", r.Target, r.Port)
		} else {
			res.Output = fmt.Sprintf("TCP connection to %s:%d failed or timed out (exit %d)", r.Target, r.Port, res.ExitCode)
		}
	}
	res.FinishedAt = time.Now().UTC()

	verdict := "ok"
	if !res.OK {
		verdict = "failed"
	}
	_ = p.Audit.Write(audit.Entry{Remote: remote, Action: "probe " + r.Type, Lab: ns.GetLabels()[guard.LabelLab], Objects: []string{res.Source + " -> " + r.Target + portSuffix(r.Port)}, Result: "ok", Detail: "finish " + pod.GetName() + " probe=" + verdict})
	p.mu.Lock()
	p.recent = append([]Result{*res}, p.recent...)
	if len(p.recent) > 20 {
		p.recent = p.recent[:20]
	}
	p.mu.Unlock()
	return res, nil
}

// Cleanup deletes probe pods left behind by an earlier crash (label selected).
func (p *Runner) Cleanup(ctx context.Context) int {
	pods, err := p.C.List(ctx, gvkPod, guard.LabelManaged+"=true,"+LabelProbe+"=true")
	if err != nil {
		return 0
	}
	n := 0
	for i := range pods {
		o := &pods[i]
		o.SetGroupVersionKind(gvkPod)
		if strings.HasPrefix(o.GetNamespace(), guard.NamePrefix) && p.C.Delete(ctx, guard.RefOf(o), string(o.GetUID()), false) == nil {
			n++
		}
	}
	return n
}

var gvkPod = schema.GroupVersionKind{Version: "v1", Kind: "Pod"}

// Recent returns the last results, newest first (memory only).
func (p *Runner) Recent() []Result {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]Result{}, p.recent...)
}

func portSuffix(port int) string {
	if port == 0 {
		return ""
	}
	return ":" + strconv.Itoa(port)
}
