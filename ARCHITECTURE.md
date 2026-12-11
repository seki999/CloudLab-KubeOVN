# Architecture

## Repository layout

```text
apps/web/                     Vue 3 + Vite + Pinia + vue-i18n + Vue Flow (browser console, Mode A)
packages/network-simulator/   Pure TypeScript network engine: CIDR/IPAM, routing (LPM), SG, NACL,
                              NAT, peering, Virtual WAN gateways, packet walk, validation, presets,
                              11 auto-verified browser labs
packages/terraform-generator/ Topology -> Kube-OVN YAML, local-lab Terraform (kubernetes provider),
                              AWS/OCI/Azure/GCP reference Terraform (never applied)
labs/NN-slug/                 30 lessons: README.md (YAML front matter + 12 required sections),
                              optional manifests/ and verify.sh for the LIVE LAB
infrastructure/               versions.env (pinned versions), cloudlab-system manifests (console in
                              cluster), kube-ovn notes + generated YAML, kustomize, terraform
scripts/windows/              PowerShell module, qcow2->VHD converter (C#), cloud-init template
scripts/linux/                provision.sh (guest provisioning), lib.sh
scripts/dev/                  generate-examples.ts
cloudlab                      Bash CLI used inside the lab VM
*.ps1 / Start-CloudLab.bat    Windows one-click lifecycle (install/start/stop/update/uninstall/check)
tests/e2e/                    Playwright smoke tests against the production build
```

`apps/api` (Go, client-go) is **not created yet**; it is Phase 2.

## Browser mode (A)

```text
Vue views ──> Pinia stores ──> @cloudlab/network-simulator (pure functions)
                 │                       │
                 └─ IndexedDB (workspaces, snapshots, learning record)
```

- **Topology model** (`cloudlab.topology/v1`): VPCs, subnets, route tables, SGs, NACLs, gateways
  (igw, nat, peering, tgw, drg, vgw, dxgw, vpn), instances. Workspaces: the console plus one isolated
  workspace per lab / troubleshooting scenario.
- **Packet engine** walks: source SG egress → subnet NACL egress → subnet route table (LPM; local >
  static > bgp, then metric) → gateway (IGW 1:1 NAT, NAT GW SNAT, peering, router gateways with their own
  route tables, BGP withdrawal when a next hop is down) → destination NACL/SG ingress → listener check;
  then the return path (stateful SG/conntrack, stateless NACL, asymmetric-NAT detection). TTL loops and
  MTU/DF are modelled. Every hop records decision, matched rule, NAT before/after and OSI layer.
- Results are always labelled **SIMULATION**. Dashboards never show invented metrics (N/A instead).
- Public addresses use RFC 5737 documentation ranges.

## Local live lab (B)

```text
Windows 11                                   Hyper-V VM "CloudLab-KubeOVN" (Ubuntu 24.04 cloud image)
Install-CloudLab.ps1 ──ssh/scp (key only)──> provision.sh: containerd, kubeadm (single node),
Start-CloudLab.ps1                            Kube-OVN (only CNI), local-path, cloudlab-system
  └─ ssh -L 127.0.0.1:18080 ──────────────> NodePort 30080 bound to 192.168.254.10 (dummy cl0)
browser http://127.0.0.1:18080                 console built in-cluster by a Job (node:22-alpine)
```

- Stable node address 192.168.254.10 on a dummy interface keeps the cluster valid when the Default
  Switch DHCP address changes after a Windows reboot.
- kube context is renamed `cloudlab`; the CLI and the local-lab Terraform refuse other contexts.
- Lab objects carry `cloudlab.io/managed=true` and `cloudlab.io/lab=lessonNN`; cleanup selects by
  label only. ResourceQuotas bound CPU, memory and pod counts per lab namespace.

## Hybrid mode (C, planned)

A Go backend bound to 127.0.0.1 will expose a narrow, typed API (no shell): diff topology vs cluster,
show the plan, require explicit confirmation, apply with a restricted ServiceAccount, write an audit log,
verify, roll back. Terraform apply/destroy will only accept a plan file that was shown to the user.

## Key decisions

| Decision | Reason |
| --- | --- |
| Simulator in pure TS, shared by UI and tests | Deterministic, unit-testable, works on GitHub Pages |
| Lessons as Markdown in `labs/` | Readable on GitHub; bundled at build time; tested for completeness |
| Hash routing | Works on GitHub Pages without server rewrites |
| Kube-OVN via pinned `install.sh` tag | Official method; SHA-256 of the script recorded at install |
| qcow2→VHD converter in C# | Official Ubuntu cloud image without third-party conversion tools |
| Console built inside the VM | The Windows host needs no Node.js |
| `@vue-flow/core` 1.x | Works today; upstream recommends `@xyflow/vue` — migration tracked in ROADMAP |
