// Command cloudlab-api is the CloudLab LIVE LAB backend.
//
// It listens on 127.0.0.1 by default. Inside the lab cluster it runs as
// cloudlab-system/cloudlab-api with a restricted ServiceAccount and is reached only
// through the console's nginx proxy (NetworkPolicy), which itself is reached only via
// the Windows loopback SSH tunnel.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/audit"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/engine"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/kube"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/labverify"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/probe"
	"github.com/seki999/CloudLab-KubeOVN/services/api/internal/server"
)

func main() {
	listen := flag.String("listen", "127.0.0.1:8787", "listen address; non-loopback addresses require -in-cluster")
	inCluster := flag.Bool("in-cluster", false, "use the pod's ServiceAccount (deployment in cloudlab-system)")
	kubeconfig := flag.String("kubeconfig", "", "kubeconfig path (default loading rules otherwise)")
	kubeContext := flag.String("context", "", "kube context; must start with \"cloudlab\"")
	labsDir := flag.String("labs-dir", "labs", "directory with labs/NN-slug/manifests")
	dataDir := flag.String("data-dir", "", "directory for execution records (empty: memory only)")
	auditPath := flag.String("audit-log", "", "append-only audit log file (empty: stdout only)")
	allowedHosts := flag.String("allowed-hosts", "cloudlab-api", "comma-separated extra Host values accepted besides loopback")
	probeImage := flag.String("probe-image", "", "image for diagnostic probe pods (busybox; pinned in versions.env); empty disables probes")
	version := flag.Bool("version", false, "print version and exit")
	flag.Parse()
	if *version {
		fmt.Println(server.Version)
		return
	}

	host, _, err := net.SplitHostPort(*listen)
	if err != nil {
		log.Fatalf("invalid -listen: %v", err)
	}
	if ip := net.ParseIP(host); !*inCluster && (ip == nil || !ip.IsLoopback()) && host != "localhost" {
		log.Fatalf("refusing to listen on %s: outside the lab cluster the API binds to loopback only", *listen)
	}

	rc, target, err := kube.RestConfig(kube.Config{InCluster: *inCluster, Kubeconfig: *kubeconfig, Context: *kubeContext})
	if err != nil {
		log.Fatal(err)
	}
	cluster, err := kube.New(rc)
	if err != nil {
		log.Fatal(err)
	}
	al, err := audit.Open(*auditPath)
	if err != nil {
		log.Fatal(err)
	}
	defer al.Close()
	eng, err := engine.New(cluster, al, *dataDir)
	if err != nil {
		log.Fatal(err)
	}
	var hosts []string
	for _, h := range strings.Split(*allowedHosts, ",") {
		if h = strings.TrimSpace(h); h != "" {
			hosts = append(hosts, h)
		}
	}
	var pr *probe.Runner
	if *probeImage != "" {
		pr = &probe.Runner{C: cluster, Audit: al, Image: *probeImage, Timeout: 60 * time.Second, Every: time.Second}
		cctx, ccancel := context.WithTimeout(context.Background(), 20*time.Second)
		if n := pr.Cleanup(cctx); n > 0 {
			log.Printf("removed %d leftover probe pod(s)", n)
		}
		ccancel()
	}
	vr := &labverify.Runner{C: cluster, Probe: pr, ReadyTimeout: 60 * time.Second, Every: 2 * time.Second}
	srv := &server.Server{Engine: eng, Probe: pr, Verify: vr, Cluster: cluster, Audit: al, LabsDir: *labsDir, Target: target, AllowedHosts: hosts}
	hs := &http.Server{
		Addr:              *listen,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      180 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    32 << 10,
	}
	if err := al.Write(audit.Entry{Actor: "system", Action: "api start", Result: "ok", Detail: fmt.Sprintf("version=%s listen=%s target=%s", server.Version, *listen, target)}); err != nil {
		log.Fatal(err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = hs.Shutdown(sctx)
	}()
	log.Printf("cloudlab-api %s listening on %s (%s)", server.Version, *listen, target)
	if err := hs.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
