#!/usr/bin/env bash
# Verifies Lesson 6: both subnets exist in VPC cl-aws-tokyo, pods get addresses from
# the right subnet, and the two subnets can reach each other through the VPC router.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
for s in cl-aws-public cl-aws-private; do
  vpc=$(kubectl get subnet "$s" -o jsonpath='{.spec.vpc}' 2>/dev/null) || fail "subnet $s missing"
  [ "$vpc" = "cl-aws-tokyo" ] || fail "subnet $s belongs to '$vpc'"
done
kubectl -n cl-aws-public wait --for=condition=Ready pod/cl-web --timeout=120s >/dev/null || fail "cl-web not ready"
kubectl -n cl-aws-private wait --for=condition=Ready pod/cl-app --timeout=120s >/dev/null || fail "cl-app not ready"
web_ip=$(kubectl -n cl-aws-public get pod cl-web -o jsonpath='{.status.podIP}')
app_ip=$(kubectl -n cl-aws-private get pod cl-app -o jsonpath='{.status.podIP}')
case "$web_ip" in 10.10.1.*) ;; *) fail "cl-web IP $web_ip not in 10.10.1.0/24";; esac
case "$app_ip" in 10.10.2.*) ;; *) fail "cl-app IP $app_ip not in 10.10.2.0/24";; esac
# TCP instead of ping: the lab pods run as non-root and busybox ping needs raw sockets.
kubectl -n cl-aws-public exec cl-web -- sh -c "nc -w 3 $app_ip 8080 </dev/null" || fail "cl-web cannot reach cl-app:8080"
echo "PASS: VPC cl-aws-tokyo with public ($web_ip) and private ($app_ip) subnets"
