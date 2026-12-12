// Package kube is the only code that talks to the Kubernetes API.
package kube

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/guard"
	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime/schema"
	k8stypes "k8s.io/apimachinery/pkg/types"
	"k8s.io/client-go/discovery"
	"k8s.io/client-go/discovery/cached/memory"
	"k8s.io/client-go/dynamic"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	"k8s.io/client-go/restmapper"
	"k8s.io/client-go/tools/clientcmd"
)

// FieldManager identifies this API in managedFields.
const FieldManager = "cloudlab-api"

// Cluster is what the engine needs from Kubernetes.
type Cluster interface {
	// Get returns nil, nil when the object does not exist.
	Get(ctx context.Context, ref guard.Ref) (*unstructured.Unstructured, error)
	// Apply is a server-side apply; dryRun asks the API server to validate and default
	// the object without persisting it.
	Apply(ctx context.Context, obj *unstructured.Unstructured, dryRun bool) (*unstructured.Unstructured, error)
	// Delete removes the object only if its UID still matches.
	Delete(ctx context.Context, ref guard.Ref, uid string, dryRun bool) error
	// List lists objects of gvk across all namespaces matching a label selector.
	List(ctx context.Context, gvk schema.GroupVersionKind, selector string) ([]unstructured.Unstructured, error)
	// Version returns the API server version, e.g. v1.34.13.
	Version(ctx context.Context) (string, error)
	// Logs returns the (size-capped) log of a pod's only container.
	Logs(ctx context.Context, namespace, pod string) (string, error)
}

// Config selects how to reach the cluster.
type Config struct {
	InCluster  bool
	Kubeconfig string // optional path; default loading rules otherwise
	Context    string // optional; must start with "cloudlab"
}

// ContextPrefix is required for kubeconfig contexts, so a production cluster is never used.
const ContextPrefix = "cloudlab"

// RestConfig builds the client configuration and enforces the context rule.
func RestConfig(c Config) (*rest.Config, string, error) {
	if c.InCluster {
		rc, err := rest.InClusterConfig()
		if err != nil {
			return nil, "", fmt.Errorf("in-cluster config: %w", err)
		}
		return rc, "in-cluster (cloudlab-system/cloudlab-api)", nil
	}
	rules := clientcmd.NewDefaultClientConfigLoadingRules()
	if c.Kubeconfig != "" {
		rules.ExplicitPath = c.Kubeconfig
	}
	cc := clientcmd.NewNonInteractiveDeferredLoadingClientConfig(rules, &clientcmd.ConfigOverrides{CurrentContext: c.Context})
	raw, err := cc.RawConfig()
	if err != nil {
		return nil, "", fmt.Errorf("kubeconfig: %w", err)
	}
	ctxName := c.Context
	if ctxName == "" {
		ctxName = raw.CurrentContext
	}
	if !strings.HasPrefix(ctxName, ContextPrefix) {
		return nil, "", fmt.Errorf("refusing kube context %q: only contexts starting with %q (the dedicated lab cluster) are allowed", ctxName, ContextPrefix)
	}
	rc, err := cc.ClientConfig()
	if err != nil {
		return nil, "", err
	}
	return rc, "kubeconfig context " + ctxName, nil
}

// Real implements Cluster with the dynamic client.
type Real struct {
	core   kubernetes.Interface
	dyn    dynamic.Interface
	disc   discovery.DiscoveryInterface
	mu     sync.Mutex
	mapper *restmapper.DeferredDiscoveryRESTMapper
}

// New connects using rc.
func New(rc *rest.Config) (*Real, error) {
	rc = rest.CopyConfig(rc)
	rc.UserAgent = "cloudlab-api"
	rc.QPS, rc.Burst = 20, 40
	dc, err := discovery.NewDiscoveryClientForConfig(rc)
	if err != nil {
		return nil, err
	}
	dyn, err := dynamic.NewForConfig(rc)
	if err != nil {
		return nil, err
	}
	core, err := kubernetes.NewForConfig(rc)
	if err != nil {
		return nil, err
	}
	return &Real{core: core, dyn: dyn, disc: dc, mapper: restmapper.NewDeferredDiscoveryRESTMapper(memory.NewMemCacheClient(dc))}, nil
}

func (r *Real) mapping(gvk schema.GroupVersionKind) (*meta.RESTMapping, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	m, err := r.mapper.RESTMapping(gvk.GroupKind(), gvk.Version)
	if meta.IsNoMatchError(err) {
		r.mapper.Reset() // a CRD may have been installed since the cache was filled
		m, err = r.mapper.RESTMapping(gvk.GroupKind(), gvk.Version)
	}
	if err != nil {
		return nil, fmt.Errorf("%s is not served by this cluster: %w", gvk.String(), err)
	}
	return m, nil
}

func (r *Real) resource(gvk schema.GroupVersionKind, ns string) (dynamic.ResourceInterface, bool, error) {
	m, err := r.mapping(gvk)
	if err != nil {
		return nil, false, err
	}
	namespaced := m.Scope.Name() == meta.RESTScopeNameNamespace
	if namespaced {
		return r.dyn.Resource(m.Resource).Namespace(ns), true, nil
	}
	return r.dyn.Resource(m.Resource), false, nil
}

func dry(d bool) []string {
	if d {
		return []string{metav1.DryRunAll}
	}
	return nil
}

func (r *Real) Get(ctx context.Context, ref guard.Ref) (*unstructured.Unstructured, error) {
	ri, _, err := r.resource(ref.GVK(), ref.Namespace)
	if err != nil {
		return nil, err
	}
	o, err := ri.Get(ctx, ref.Name, metav1.GetOptions{})
	if apierrors.IsNotFound(err) {
		return nil, nil
	}
	return o, err
}

func (r *Real) Apply(ctx context.Context, obj *unstructured.Unstructured, dryRun bool) (*unstructured.Unstructured, error) {
	ri, _, err := r.resource(obj.GroupVersionKind(), obj.GetNamespace())
	if err != nil {
		return nil, err
	}
	return ri.Apply(ctx, obj.GetName(), obj, metav1.ApplyOptions{FieldManager: FieldManager, Force: true, DryRun: dry(dryRun)})
}

func (r *Real) Delete(ctx context.Context, ref guard.Ref, uid string, dryRun bool) error {
	if uid == "" {
		return errors.New("delete without a UID precondition is not allowed")
	}
	ri, _, err := r.resource(ref.GVK(), ref.Namespace)
	if err != nil {
		return err
	}
	bg := metav1.DeletePropagationBackground
	u := k8stypes.UID(uid)
	err = ri.Delete(ctx, ref.Name, metav1.DeleteOptions{Preconditions: &metav1.Preconditions{UID: &u}, PropagationPolicy: &bg, DryRun: dry(dryRun)})
	if apierrors.IsNotFound(err) {
		return nil
	}
	return err
}

func (r *Real) List(ctx context.Context, gvk schema.GroupVersionKind, selector string) ([]unstructured.Unstructured, error) {
	m, err := r.mapping(gvk)
	if err != nil {
		return nil, err
	}
	l, err := r.dyn.Resource(m.Resource).List(ctx, metav1.ListOptions{LabelSelector: selector})
	if err != nil {
		return nil, err
	}
	return l.Items, nil
}

func (r *Real) Version(ctx context.Context) (string, error) {
	v, err := r.disc.ServerVersion()
	if err != nil {
		return "", err
	}
	return v.GitVersion, nil
}

func typesUID(s string) k8stypes.UID { return k8stypes.UID(s) }

func (r *Real) Logs(ctx context.Context, namespace, pod string) (string, error) {
	limit := int64(64 * 1024)
	b, err := r.core.CoreV1().Pods(namespace).GetLogs(pod, &corev1.PodLogOptions{LimitBytes: &limit}).DoRaw(ctx)
	return string(b), err
}
