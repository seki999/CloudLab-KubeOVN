#!/usr/bin/env bash
# Verifies Lesson 5: Kube-OVN is healthy and is the only CNI on this node.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
kubectl -n kube-system rollout status deploy/kube-ovn-controller --timeout=60s >/dev/null || fail "kube-ovn-controller not ready"
kubectl get vpc ovn-cluster >/dev/null 2>&1 || fail "default VPC ovn-cluster not found"
others=$(sudo -n find /etc/cni/net.d -maxdepth 1 -type f \( -name '*.conf' -o -name '*.conflist' -o -name '*.json' \) ! -name '*kube-ovn*') || { echo 'FAIL cannot read /etc/cni/net.d (needs sudo)'; exit 1; }
[ -z "$others" ] || fail "unexpected CNI config present: $others"
echo "PASS: Kube-OVN healthy and is the only CNI"
