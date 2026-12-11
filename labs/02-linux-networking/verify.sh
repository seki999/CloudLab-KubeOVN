#!/usr/bin/env bash
# Verifies Lesson 2: namespaces cl-a / cl-b exist and can reach each other.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
for ns in cl-a cl-b; do
  ip netns list | grep -qw "$ns" || fail "namespace $ns not found"
done
ip netns exec cl-a ping -c 2 -W 1 10.99.0.2 >/dev/null || fail "cl-a cannot reach 10.99.0.2"
echo "PASS: cl-a <-> cl-b reachable"
