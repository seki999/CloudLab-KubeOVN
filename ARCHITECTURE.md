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

`services/api` (Go 1.25+, client-go v0.34.13) is the LIVE LAB backend; it is not an npm workspace.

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

## LIVE LAB API and hybrid mode (C)

```text
browser http://127.0.0.1:18080/#/live
  └─ same origin /api/ ─> nginx (cloudlab-web, refuses foreign Host names: DNS rebinding)
                            └─ ClusterIP cloudlab-api:8787 (NetworkPolicy: only cloudlab-web + kubelet)
                                 └─ client-go, ServiceAccount cloudlab-system/cloudlab-api
                                      └─ API server: RBAC (kinds) + ValidatingAdmissionPolicy (scope)
```

- **Built in-cluster** by a Job (`golang` image pinned in `versions.env`, modules verified against
  `go.sum`), run from a hostPath binary on a distroless static image as UID 65532, read-only root FS.
- **Endpoints** (no shell, no generic proxy): `GET health|state|labs|executions|audit`,
  `POST plans` (`apply` from a lesson number or a manifest, `destroy` by lab label, `rollback` of an
  execution), `GET plans/{id}`, `POST plans/{id}/execute` with the plan's confirmation code,
  `POST probes` / `GET probes` (diagnostics, below), `POST labs/{id}/verify` (lesson checks).
- **Plan**: manifests pass `internal/guard` (kind allowlist, `cl-*` names/namespaces, ownership labels
  stamped, pod rules: limits required, no host namespaces/hostPath/privileged/hostPort, capability
  allowlist, ClusterIP services only, size/object/pod caps), then a server-side apply **dry run** per
  object; the diff is live object vs dry-run result. Objects that exist without
  `cloudlab.io/managed=true` block the plan.
- **Execute**: one at a time (lock → HTTP 423), code must match, plan must be pending and unexpired,
  and every object must still have the planned resourceVersion (else 409 "stale plan", the same idea as
  Terraform's saved-plan check). An audit record is written before any change; snapshots of every
  changed/deleted object are persisted (`/var/lib/cloudlab/api`) so **rollback** works after restarts.
  Afterwards Pods, Deployments and Subnets are polled until Ready (bounded).
- **Destroy** selects `cloudlab.io/managed=true,cloudlab.io/lab=<lab>,cloudlab.io/system!=true` and
  deletes with a UID precondition.
- **Lesson checks** (`internal/labverify`): `labs/NN-slug/verify.yaml` lists declarative checks
  (`field`, `ready`, `podIP`, `endpoints`, `probe` with `expect: reachable|blocked`) and states its
  `coverage`. `full` means the same assertions as `verify.sh`; `partial` must list what is not covered
  (a test refuses `full` when `verify.sh` uses `vtysh`, `kubectl ko`, `ip netns` or DF pings).
  `verify.sh` stays the complete check in the VM (`cloudlab lab verify`).
- **Faults** (`internal/faults`): `labs/NN-slug/faults/<id>.yaml` holds a complete copy of some of the
  lesson's own objects with one mistake, translated title/symptom/hint, and `breaks` (the lesson checks
  that must fail). `POST plans {action: fault}` turns it into an ordinary apply plan (diff, code,
  stale check, audit with the fault's source); repair is a rollback, a re-apply of the lesson or the
  student's own YAML. Tests require that a fault only changes existing lesson objects with the same
  labels, actually differs from them and names real checks.
- **Diagnostics** (`internal/probe`): `ping`, `tcp` (busybox `nc`) or `traceroute` from a lab pod to an
  IPv4 address. There is no `pods/exec`: the API creates a short-lived pod (`cl-probe-<id>`, labelled
  `cloudlab.io/probe=true`, 100m/32Mi limits, all capabilities dropped except `NET_RAW`, 40 s deadline)
  in the source pod's namespace with the source's `logical_switch`, `security_groups` and
  `port_security` annotations, so it sees the network like the source pod but with its own IP. The
  command is a fixed argv built from the validated type/IP/port; the output comes from `pods/log`; the
  pod is deleted afterwards (and leftovers on API start). One probe at a time; each is audited.
- Hybrid mode sends the Kube-OVN YAML that Terraform Studio generates from the browser topology through
  the same plan/confirm path. It uses server-side apply, **not** `terraform plan/apply`.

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
