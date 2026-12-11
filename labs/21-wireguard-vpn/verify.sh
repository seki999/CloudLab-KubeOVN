#!/usr/bin/env bash
# Verifies Lesson 21: tunnel passes traffic at MTU and rejects oversized DF packets.
set -euo pipefail
fail() { echo "FAIL: $*"; exit 1; }
x() { kubectl -n cl-vpn exec cl-wg-a -- sh -c "$1"; }
x 'ping -c 2 -W 2 172.31.255.2 >/dev/null' || fail "no connectivity through wg0"
x 'ping -c 1 -W 2 -M do -s 1392 172.31.255.2 >/dev/null' || fail "1420-byte packet did not pass"
if x 'ping -c 1 -W 2 -M do -s 1472 172.31.255.2 >/dev/null 2>&1'; then fail "1500-byte DF packet passed a 1420 MTU tunnel"; fi
echo "PASS: WireGuard tunnel up, MTU 1420 enforced"
