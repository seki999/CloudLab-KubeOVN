#!/usr/bin/env bash
# Verifies Lesson 16: cl-app (AWS-style VPC) and cl-oci-app (OCI-style VPC) reach each other.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
kubectl -n cl-oci-private wait --for=condition=Ready pod/cl-oci-app --timeout=120s >/dev/null || fail "cl-oci-app not ready"
app_ip=$(kubectl -n cl-aws-private get pod cl-app -o jsonpath='{.status.podIP}') || fail "Lesson 6 pod cl-app missing"
kubectl -n cl-aws-private exec cl-app -- ping -c 2 -W 2 10.20.2.10 >/dev/null || fail "AWS -> OCI failed"
kubectl -n cl-oci-private exec cl-oci-app -- ping -c 2 -W 2 "$app_ip" >/dev/null || fail "OCI -> AWS failed"
echo "PASS: VPC peering works in both directions"
