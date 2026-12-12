#!/usr/bin/env bash
# Verifies Lesson 9: both static routes are programmed into the OVN logical router.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
routes=$(kubectl ko exec nbctl -- lr-route-list cl-aws-tokyo) || fail "cannot list routes (is Lesson 6 applied?)"
echo "$routes" | grep -q '10.20.2.0/24' || fail "10.20.2.0/24 route missing"
echo "$routes" | grep -q '10.20.0.0/16' || fail "10.20.0.0/16 route missing"
echo "PASS: static routes present in OVN"
