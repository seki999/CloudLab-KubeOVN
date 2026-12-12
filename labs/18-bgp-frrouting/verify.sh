#!/usr/bin/env bash
# Verifies Lesson 18: both FRR pods have an Established session and learned 1 prefix.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
for _ in $(seq 1 30); do
  got=$(kubectl -n cl-bgp exec cl-frr-cloud -c frr -- vtysh -c 'show ip bgp' 2>/dev/null | grep -c '10.20.0.0/16' || true)
  [ "$got" -ge 1 ] && break
  sleep 2
done
kubectl -n cl-bgp exec cl-frr-cloud -c frr -- vtysh -c 'show ip bgp' | grep -q '10.20.0.0/16' || fail "cloud did not learn 10.20.0.0/16"
kubectl -n cl-bgp exec cl-frr-onprem -c frr -- vtysh -c 'show ip bgp' | grep -q '10.10.0.0/16' || fail "onprem did not learn 10.10.0.0/16"
echo "PASS: eBGP established, prefixes exchanged"
