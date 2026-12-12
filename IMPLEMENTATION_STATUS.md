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
| E2E smoke (home, lessons, Packet Journey, lab verify, troubleshooting, Terraform Studio, topology, all main routes, no fake metrics, LIVE LAB page shows no data without a backend) | ✅ | `npx playwright test` (12 tests, Chromium) |
| LIVE LAB API (Go): guard rules, diff/rollback cleaning, plan → confirm → execute → rollback, stale/expired/replayed plans, lock, destroy by label only, persistence across restart, request protections (DNS rebinding, Origin, CSRF header, unknown fields, no exec endpoint), kube-context refusal, every lesson manifest and the generated Studio manifest pass the guard | ✅ | `go test ./...` in `services/api` (CI job `api` adds `-race`); `liveApi.test.ts` (vitest) |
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


## LIVE LAB API — Phase 2 (2026-12-12, same machine and cluster)

| Area | Status | Evidence |
| --- | --- | --- |
| In-cluster build (golang:1.27.5-alpine, `go mod verify`) and deployment via `provision.sh` (step `api`) | ✅ | provision re-run 3× on the installed VM, exit 0; `cloudlab doctor` adds 2 API checks, all pass |
| `GET /state` shows real data | ✅ | node `cloudlab` v1.34.13, Kube-OVN v1.17.0, VPCs/subnets with live IP usage (e.g. `ovn-default 6/65533`), lab pods with their real IPs |
| ValidatingAdmissionPolicy `cloudlab-api-guard` | ✅ | impersonating the ServiceAccount: namespace `prod-db`, ConfigMap in kube-system, deleting `cloudlab-web`, deleting VPC `ovn-cluster`, unlabelled `cl-x`, system-labelled `cl-x` all denied; Secrets and ClusterRoles forbidden by RBAC; labelled `cl-x` allowed (server dry runs) |
| Lesson 6 through the API: plan → wrong code refused → execute → readiness checks → `cloudlab lab verify 6` PASS → replay refused | ✅ | pods Ready at 10.10.1.2 / 10.10.2.2 |
| Stale plan | ✅ | VPC annotated after planning → execute refused with HTTP 409 naming the object |
| Update + rollback (lesson 9 on lesson 6's VPC) | ✅ | diff showed only `spec.staticRoutes`; verify 9 PASS; rollback removed both routes from OVN (`lr-route-list`); second rollback refused |
| Destroy by label + rollback of the destroy after an API restart | ✅ | 7 objects deleted, platform healthy; restored from snapshots, `verify 6` PASS again |
| Hybrid mode from the browser (Terraform Studio topology → LIVE LAB page) | ✅ | 44-object plan passed server dry run; executed with the code in the UI; 10 subnets Ready, 10 pods Ready at the planned IPs (10.10.1.10 … 10.40.2.10); destroyed by label from the UI (44 items) |
| Live diagnostics (probe pods) on lesson 11 | ✅ | TCP `cl-app-sg → 10.10.2.20:5432` established (probe placed in `cl-sg-app`), `cl-web → 10.10.2.20:5432` failed, same as `cloudlab lab verify 11` (PASS); ping 3/3; traceroute `10.10.1.1 → 10.10.2.2`; target `10.10.2.2; id` and source in kube-system refused (400); no probe pod left; start/finish of each probe in the audit log; also run from the Packet Journey page in the browser |
| Lesson checks through the API (`labs/NN/verify.yaml`, `POST /labs/{id}/verify`) | ✅ | Lessons 4, 6, 11, 16 (full) and 9 (partial: OVN router table stays in the CLI) give the same verdict as `cloudlab lab verify` on the real cluster; lesson 6 before applying: FAIL with a reason per check; `cl-sg-db` opened to `0.0.0.0/0` by hand → API FAIL on "web tier cannot reach db:5432" (CLI FAIL too), re-planning lesson 11 showed the three drifted fields, after applying both PASS; also run from the LIVE LAB page |
| LIVE fault injection (`labs/NN/faults/*.yaml`, plan action `fault`) | ✅ | All 5 faults proven on the cluster: before → PASS; injected through plan + confirmation code; during → the API check fails on exactly the checks the fault lists and `cloudlab lab verify` fails too; rollback of the execution → both PASS. `04/service-selector-typo` (endpoints), `06/private-subnet` (public → private tcp/8080), `11/sg-db-open` (web tier blocked), `11/sg-db-wrong-port` (app → db), `16/peering-one-side` (both directions). Also injected from the LIVE LAB page and repaired by re-applying lesson 11. The audit log names the fault file |
| Request protections on the real proxy | ✅ | foreign Host → 421 (nginx); POST without `X-CloudLab-Request` → 403 |

Bugs found on the real cluster and fixed: the API rejected the VM-internal Host the doctor uses; Kube-OVN
v1.17 names the resource `security-groups`; the admission policy errored on cluster-scoped requests
(no `namespace` key) and, failing closed, blocked legitimate lab objects; Studio pods need
`NET_BIND_SERVICE`; the audit panel lost history on restart (now reloaded from the file); the probe
panel showed raw i18n keys (strings were outside the `live` block; an e2e assertion now catches it).

## Written but NOT verified in a real environment

| Area | Status | Notes |
| --- | --- | --- |
| Install-CloudLab.ps1 final steps `verify` → `shortcut` → automatic Start-CloudLab in one uninterrupted run | 🟡 | The same checks passed when run manually, but the last installer run froze (QuickEdit) before reaching them; a clean single run is still to be observed |
| Cold Start-CloudLab with the stale-address fix in one run | 🟡 | The fix was tested against the reproduced stale/new addresses; a full Stop → cold Start cycle with the new code is still to be observed |
| Start/Stop without UAC via Hyper-V Administrators (after sign-out) | 🟡 | Group membership added; not yet effective in the tested session |
| Update-CloudLab.ps1 / Uninstall-CloudLab.ps1 | 🟡 | Parse-checked only |
| Pinned optional versions (KubeVirt v1.6.0, ingress-nginx chart 4.12.1) | 🟡 | Not installed yet (on-demand per lesson) |
| Lessons 22 (ingress-nginx) and 28 (KubeVirt) optional-component installs via `cloudlab lab start` | 🟡 | Not run |
| LIVE LAB API on a **fresh** install (provision step `api` in the first run) | 🟡 | Verified by re-running provision on the installed VM, not yet in a from-scratch install |

## Not implemented

| Area | Status |
| --- | --- |
| `terraform plan/apply` driven by the backend (the API applies Kube-OVN YAML with server-side apply instead) | ⏳ |
| Packet capture (tcpdump) and OVN `ovn-trace` through the API; probes are ping / TCP / traceroute only | ⏳ |
| API checks for lessons 2, 5, 18, 21 and the OVN part of 9 (they need host access or state inside pods: netns, CNI files, `vtysh`, WireGuard MTU, `kubectl ko`); still `cloudlab lab verify` | ⏳ |
| More LIVE faults (only 5 so far, lessons 4/6/11/16; the 30 troubleshooting scenarios stay SIMULATION), VPC NAT gateway labs, automated APISIX/Knative/Prometheus installs | ⏳ Phase 3–4 |
| 3D topology, capstone device simulator, AI tutor | ⏳ Phase 5 (UI shows them as planned/disabled) |
| Lesson translations (en/ja); UI is translated | ⏳ |
| Multi-node lab cluster; other Windows builds / AMD CPUs / Lite and Full profiles | ⏳ only one machine and profile tested |
