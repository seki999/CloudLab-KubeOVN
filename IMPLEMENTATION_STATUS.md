# Implementation status

Last updated: 2026-12-12. Statuses: ✅ implemented and tested · 🟡 implemented, not verified in a real
environment · ⏳ not implemented. Nothing below is marked ✅ without an automated test or a run.

## Verified in this repository

| Area | Status | Evidence |
| --- | --- | --- |
| Network simulator (CIDR, LPM routing, SG, NACL, NAT, peering, WAN gateways, BGP withdrawal, MTU, TTL, return path) | ✅ | `packages/network-simulator/test` (vitest) |
| 11 browser labs: each fails initially and passes with its reference solution | ✅ | `packet.test.ts` |
| Kube-OVN YAML / Terraform generation | ✅ | `generator.test.ts`; `terraform fmt -check` and `terraform validate` pass for local-lab and the 4 reference modules (validate only, never applied) |
| 30 lessons with all 12 required sections, ≥3 quiz questions, glossary, references | ✅ | `apps/web/src/content/content.test.ts` |
| 30 troubleshooting scenarios: 16 simulated faults fail when injected and pass when repaired; 14 diagnosis scenarios with outputs labelled SAMPLE | ✅ | `content.test.ts` |
| Web console: typecheck, lint, production build | ✅ | `npm run typecheck`, `npm run lint`, `npm run build` |
| E2E smoke (home, lessons, Packet Journey, lab verify, troubleshooting, Terraform Studio, topology, all main routes, no fake metrics) | ✅ | `npx playwright test` (10 tests, Chromium) |
| qcow2 → fixed VHD converter | ✅ | byte-exact on a synthetic qcow2; converted the real Ubuntu 24.04 cloud image, accepted by `Convert-VHD`, VM booted from it (2026-12-12) |
| PowerShell scripts parse; Check-Environment.ps1 runs | ✅ | Parser check; ran on Windows 11 Pro (read-only) |

## First real install — Windows 11 Pro 26300, Hyper-V, profile Standard (2026-12-12)

| Area | Status | Evidence |
| --- | --- | --- |
| Install-CloudLab.ps1 steps preflight → hyperv → hvadmins → sshkey → image → disk → seed → vm → boot → sync → provision | ✅ | Logs in `%LOCALAPPDATA%\CloudLab\logs`; resumed correctly across 5 runs (completed steps skipped) |
| Ubuntu image download + SHA256SUMS check | ✅ | `SHA256 verified: 04e8f246…` |
| Gen2 VM + Secure Boot (MicrosoftUEFICertificateAuthority) + NoCloud seed ISO + cloud-init | ✅ | cloud-init `status: done`; key-only SSH works; stable address `192.168.254.10/32` on `cl0` |
| provision.sh: containerd 2.2.1, Kubernetes **v1.34.13** (kubeadm), Helm v3.17.3, **Kube-OVN v1.17.0**, local-path v0.0.31 | ✅ | node `Ready`; this pinned Kubernetes/Kube-OVN pair works on a single node (one install, not a compatibility matrix) |
| `cloudlab doctor` | ✅ | all 11 checks passed (API, node, kube-ovn-controller, kube-ovn-cni, VPC `ovn-cluster`, only CNI, CoreDNS, console) |
| In-cluster console build Job + NodePort 30080 bound to 192.168.254.10 + SSH tunnel on 127.0.0.1:18080 | ✅ | build Job completed in 26 s; console loads at http://127.0.0.1:18080; listener is loopback-only |
| All 9 LIVE lessons (2, 4, 5, 6, 9, 11, 16, 18, 21): `cloudlab lab start` → setup script → `cloudlab lab verify` | ✅ | every verify printed PASS: netns+veth (2), Deployment/Service (4), Kube-OVN health (5), custom VPC + 2 subnets (6), OVN static routes (9), security-group tiers incl. a blocked path (11), VPC peering both ways (16), eBGP between two FRR pods (18), WireGuard tunnel + MTU (21) |
| `cloudlab lab stop` / `cloudlab cleanup` | ✅ | delete by ownership label only; removed every lab object, platform stayed healthy |
| Audit log | ✅ | lab user can append, `audit.log` is append-only (`chattr +a`, truncation refused); start/stop/cleanup entries recorded |
| Start-CloudLab.ps1 (elevated path) | ✅ | warm start: health check, loopback tunnel, browser opened non-elevated via explorer.exe; tunnel keeps running after the Start window is closed (HTTP 200) |
| Stop-CloudLab.ps1 (elevated path) | ✅ | graceful shutdown in 7 s, tunnel closed, port 18080 released, data kept |
| Cluster after a cold boot | ✅ | VM got a new Default Switch address (172.25.58.222 → .100); cluster healthy on the stable node address 192.168.254.10 |

Bugs found and fixed during this install: module re-import reset installer state; a log reader could abort the
install; ssh stderr notices were fatal under Windows PowerShell 5.1; Windows tar dropped exec bits; the
`.kubernetes-cni-keep` placeholder was mistaken for a foreign CNI; the doctor CNI check silently passed without
root; NodePort check raced kube-proxy; console QuickEdit froze the installer window (now disabled per window); Start opened the browser elevated; a busy local port gave a false success; Stop tried to kill an
elevated tunnel before elevating; after a cold start Start waited on the stale KVP address (now only an address
whose SSH port answers is used). Lesson run: Pods raced the namespace→subnet binding (now pinned with
`ovn.kubernetes.io/logical_switch`); busybox ping needs root (checks use TCP); Kube-OVN v1.17 changed the
`kubectl ko` syntax (`exec nbctl --`, `trace pod/<p> -n <ns> --target`); restarting FRR killed its container
(bgpd now enabled at start); netns verify needed sudo; audit log was not writable by the lab user; `lab stop`
deleted by file instead of by label.


## Written but NOT verified in a real environment

| Area | Status | Notes |
| --- | --- | --- |
| Install-CloudLab.ps1 final steps `verify` → `shortcut` → automatic Start-CloudLab in one uninterrupted run | 🟡 | The same checks passed when run manually, but the last installer run froze (QuickEdit) before reaching them; a clean single run is still to be observed |
| Cold Start-CloudLab with the stale-address fix in one run | 🟡 | The fix was tested against the reproduced stale/new addresses; a full Stop → cold Start cycle with the new code is still to be observed |
| Start/Stop without UAC via Hyper-V Administrators (after sign-out) | 🟡 | Group membership added; not yet effective in the tested session |
| Update-CloudLab.ps1 / Uninstall-CloudLab.ps1 | 🟡 | Parse-checked only |
| Pinned optional versions (KubeVirt v1.6.0, ingress-nginx chart 4.12.1) | 🟡 | Not installed yet (on-demand per lesson) |
| Lessons 22 (ingress-nginx) and 28 (KubeVirt) optional-component installs via `cloudlab lab start` | 🟡 | Not run |

## Not implemented

| Area | Status |
| --- | --- |
| Go backend API (Mode B live state, Mode C plan/apply/rollback), LIVE LAB badges with real data | ⏳ Phase 2 (Go is not installed on the development machine) |
| Real fault injection, VPC NAT gateway labs, automated APISIX/Knative/Prometheus installs | ⏳ Phase 3–4 |
| 3D topology, capstone device simulator, AI tutor | ⏳ Phase 5 (UI shows them as planned/disabled) |
| Lesson translations (en/ja); UI is translated | ⏳ |
| Multi-node lab cluster; other Windows builds / AMD CPUs / Lite and Full profiles | ⏳ only one machine and profile tested |
| Go tests in CI | ⏳ no Go code yet |
