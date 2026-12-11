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
| E2E smoke (home, lessons, Packet Journey, lab verify, troubleshooting, Terraform Studio, no fake metrics) | ✅ | `npx playwright test` (8 tests, Chromium) |
| qcow2 → fixed VHD converter | ✅ (synthetic image) | byte-exact output and valid VHD footer checksum on a synthetic qcow2 with plain, compressed and unallocated clusters |
| PowerShell scripts parse; Check-Environment.ps1 runs | ✅ | Parser check; ran on Windows 11 Pro (read-only) |

## Written but NOT verified in a real environment

| Area | Status | Notes |
| --- | --- | --- |
| Install-CloudLab.ps1 end to end (Hyper-V enable, image download, VHDX, VM, cloud-init, provisioning) | 🟡 | Hyper-V was not enabled on the development machine and enabling it needs a reboot and the owner's consent. `Convert-VHD` on the converter output, Secure Boot with the Ubuntu image and the seed ISO are untested. |
| Start / Stop / Update / Uninstall scripts | 🟡 | Parse-checked only |
| scripts/linux/provision.sh, `cloudlab` CLI | 🟡 | `bash -n` only (ShellCheck runs in CI). Never executed on Ubuntu. |
| Pinned versions (Kubernetes v1.34, Kube-OVN v1.17.0, Helm v3.17.3, ...) | 🟡 | Not confirmed by an install. Kube-OVN v1.17 Kubernetes compatibility could not be confirmed from published docs. |
| LIVE manifests and verify.sh for lessons 2, 4, 5, 6, 9, 11, 16, 18, 21 | 🟡 | Written against the Kube-OVN CRD reference; not applied to a cluster |
| In-cluster console build (Job) and serving (NodePort via SSH tunnel) | 🟡 | Not run |

## Not implemented

| Area | Status |
| --- | --- |
| Go backend API (Mode B live state, Mode C plan/apply/rollback), LIVE LAB badges with real data | ⏳ Phase 2 (Go is not installed on the development machine) |
| Real fault injection, VPC NAT gateway labs, automated APISIX/Knative/Prometheus installs | ⏳ Phase 3–4 |
| 3D topology, capstone device simulator, AI tutor | ⏳ Phase 5 (UI shows them as planned/disabled) |
| Lesson translations (en/ja); UI is translated | ⏳ |
| Multi-node lab cluster | ⏳ |
| Go tests in CI | ⏳ no Go code yet |
