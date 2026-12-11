#!/usr/bin/env bash
# Verifies Lesson 4: the web Deployment is available and the Service has endpoints.
set -euo pipefail
ns=cl-lesson04
fail() { echo "FAIL: $*"; exit 1; }
kubectl -n "$ns" rollout status deploy/web --timeout=120s >/dev/null || fail "deployment web not ready"
eps=$(kubectl -n "$ns" get endpointslices -l kubernetes.io/service-name=web -o jsonpath='{.items[*].endpoints[*].addresses[*]}')
[ -n "$eps" ] || fail "service web has no endpoints"
echo "PASS: web is available with endpoints: $eps"
