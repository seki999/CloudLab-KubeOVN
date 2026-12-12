#!/usr/bin/env bash
# Configures eBGP between the two Lesson 18 FRR pods using their current pod IPs.
set -euo pipefail
ns=cl-bgp
ip_of() { kubectl -n "$ns" get pod "$1" -o jsonpath='{.status.podIP}'; }
cloud_ip=$(ip_of cl-frr-cloud)
onprem_ip=$(ip_of cl-frr-onprem)
[ -n "$cloud_ip" ] && [ -n "$onprem_ip" ] || { echo "pods have no IP yet"; exit 1; }

configure() { # pod asn router-id peer-ip peer-asn prefix
  # bgpd is enabled at pod start (ConfigMap cl-frr-daemons); wait until it answers.
  for _ in $(seq 1 30); do kubectl -n "$ns" exec "$1" -c frr -- vtysh -c 'show bgp summary' >/dev/null 2>&1 && break; sleep 2; done
  kubectl -n "$ns" exec "$1" -c frr -- ip route replace blackhole "$6"
  kubectl -n "$ns" exec "$1" -c frr -- vtysh \
    -c 'configure terminal' \
    -c "router bgp $2" \
    -c "bgp router-id $3" \
    -c 'no bgp ebgp-requires-policy' \
    -c "neighbor $4 remote-as $5" \
    -c 'address-family ipv4 unicast' \
    -c "network $6" \
    -c 'end' -c 'write memory' >/dev/null
}
configure cl-frr-cloud 64512 10.255.0.1 "$onprem_ip" 64600 10.10.0.0/16
configure cl-frr-onprem 64600 10.255.0.2 "$cloud_ip" 64512 10.20.0.0/16
echo "configured: cloud=$cloud_ip (AS64512) <-> onprem=$onprem_ip (AS64600)"
