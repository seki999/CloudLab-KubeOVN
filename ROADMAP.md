# Roadmap

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Browser simulation console, 2D topology, Packet Journey, 30 lessons, 11 browser labs, 30 troubleshooting scenarios, Terraform/YAML export, LMS (IndexedDB), i18n, CI, GitHub Pages; Windows installer + Linux provisioning + lesson manifests (written, unverified) | In progress — see IMPLEMENTATION_STATUS.md |
| 2 | Go backend (client-go): read live Kube-OVN state, LIVE LAB badges, Plan/Diff/Dry-run/Apply/Verify/Rollback/Destroy with confirmation and audit log; end-to-end verification of the Windows installer | Done and verified on one machine (see IMPLEMENTATION_STATUS.md). Live ping / TCP / traceroute probes between lab pods and lesson checks through the API (lessons 4, 6, 9 partly, 11, 16) are done. Still open: running `terraform plan/apply` through the backend, tcpdump / ovn-trace |
| 3 | Live fault injection in dedicated lab namespaces; VPC NAT gateway / EIP labs (Multus); FRR + WireGuard Virtual WAN in-cluster; ingress / APISIX / Knative automation | Started: 5 LIVE faults (lessons 4, 6, 11, 16) proven on the cluster; the rest planned |
| 4 | Cloud service live labs (object storage with Garage/SeaweedFS, PostgreSQL, Prometheus); multi-node install; Kube-OVN BGP speaker | Planned |
| 5 | 3D topology (Three.js); capstone device simulator (Python: metrics, SNMP traps, syslog) and dashboards; optional AI tutor (Ollama / OpenAI-compatible, no stored keys, no command execution) | Planned |

## Technical debt

- `@vue-flow/core` is deprecated upstream in favour of `@xyflow/vue`; migrate when its API is stable for our usage.
- Lesson bodies are Chinese only; en/ja translations are planned.
- Pinned component versions (infrastructure/versions.env) must be confirmed by an end-to-end install.
