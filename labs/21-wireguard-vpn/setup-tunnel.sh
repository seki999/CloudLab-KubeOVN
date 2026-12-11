#!/usr/bin/env bash
# Builds a WireGuard tunnel between cl-wg-a and cl-wg-b. Private keys are generated
# inside each pod and never leave it; only public keys are exchanged.
set -euo pipefail
ns=cl-vpn
x() { kubectl -n "$ns" exec "$1" -- sh -c "$2"; }
for p in cl-wg-a cl-wg-b; do
  for i in $(seq 1 60); do x "$p" 'command -v wg' >/dev/null 2>&1 && break; sleep 2; done
  x "$p" 'umask 077; [ -f /tmp/wg.key ] || wg genkey > /tmp/wg.key; wg pubkey < /tmp/wg.key > /tmp/wg.pub'
done
pub_a=$(x cl-wg-a 'cat /tmp/wg.pub'); pub_b=$(x cl-wg-b 'cat /tmp/wg.pub')
ip_a=$(kubectl -n "$ns" get pod cl-wg-a -o jsonpath='{.status.podIP}')
ip_b=$(kubectl -n "$ns" get pod cl-wg-b -o jsonpath='{.status.podIP}')
setup() { # pod addr peer-pub peer-endpoint peer-addr
  x "$1" "ip link del wg0 2>/dev/null; ip link add wg0 type wireguard && \
    wg set wg0 private-key /tmp/wg.key listen-port 51820 peer '$3' endpoint '$4:51820' allowed-ips '$5/32' && \
    ip addr add '$2/30' dev wg0 && ip link set wg0 mtu 1420 up"
}
setup cl-wg-a 172.31.255.1 "$pub_b" "$ip_b" 172.31.255.2
setup cl-wg-b 172.31.255.2 "$pub_a" "$ip_a" 172.31.255.1
echo "tunnel configured: cl-wg-a ($ip_a) <-> cl-wg-b ($ip_b)"
