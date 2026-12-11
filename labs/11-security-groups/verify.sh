#!/usr/bin/env bash
# Verifies Lesson 11: app (in cl-sg-app) reaches db:5432, web (no SG membership) does not.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
kubectl -n cl-aws-private wait --for=condition=Ready pod/cl-db pod/cl-app-sg --timeout=120s >/dev/null || fail "pods not ready"
kubectl -n cl-aws-private exec cl-app-sg -- sh -c "nc -w 3 10.10.2.20 5432 </dev/null" || fail "app cannot reach db:5432"
if kubectl -n cl-aws-public exec cl-web -- sh -c "nc -w 3 10.10.2.20 5432 </dev/null"; then fail "web reached db:5432 (should be blocked)"; fi
echo "PASS: security group tiers enforced"
