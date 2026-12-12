# Security

## Design rules

- The browser mode creates no real resources. API keys (AI tutor) are never persisted in the browser, the repository or GitHub Pages.
- LIVE LAB API (`services/api`): no shell or command endpoint; outside the cluster it refuses to listen on anything but loopback and refuses kube contexts not starting with `cloudlab`. In the cluster it is ClusterIP-only behind the console's nginx, and a NetworkPolicy admits only the console and kubelet probes.
- Browser-facing protections: Host / X-Forwarded-Host must be loopback or allowlisted (DNS rebinding, checked by nginx and by the API), cross-site Origins are rejected, state-changing requests need JSON plus the `X-CloudLab-Request` header (no CORS is offered), bodies are capped at 1 MiB, unknown JSON fields are rejected, lessons are addressed by number only.
- Changes need a plan the user has seen and its confirmation code; stale or expired plans are refused; one execution at a time. Every plan, refusal, execution and rollback is written to an append-only audit log (`/var/log/cloudlab/api/audit.log`, `chattr +a`); a change is not made if its audit record cannot be written.
- Diagnostics never run a command in an existing pod (the API has no `pods/exec`, `attach` or `portforward` permission). A probe is a new pod from a fixed template in a `cl-*` lab namespace; only the probe type, an IPv4 address and a port come from the request, passed as separate arguments with no shell. The probe pod gets `NET_RAW` only, resource limits and a deadline, and is deleted after reading its log.
- Least privilege: the API's ServiceAccount has RBAC only for the allowlisted kinds (no Secrets, no RBAC objects), and a ValidatingAdmissionPolicy enforced by the API server limits it to `cl-*` objects carrying `cloudlab.io/managed=true` and never `cloudlab.io/system`. Verified by impersonation: changes to kube-system, cloudlab-system, the default VPC, unlabelled or system-labelled objects are denied.
- There is no login: the API is single-user and reachable only from the Windows machine through the loopback SSH tunnel. Do not expose port 18080 or the VM to other machines.
- Real operations target only the dedicated lab cluster (kube context must start with `cloudlab`); production kubeconfigs are refused. Lab objects carry `cloudlab.io/managed=true`; deletion selects by that label and the CLI shows the objects and asks before deleting.
- Resource limits: ResourceQuota per lab namespace, requests/limits on every pod, VM size fixed by profile.
- Fault injection only inside dedicated lab namespaces / pod network namespaces; never on the host network. WireGuard and FRR run inside pods. LIVE faults are predefined files applied through the normal plan/confirm path, limited by the same guard, RBAC and admission policy, and may only modify objects the lesson itself creates.
- No public exposure by default: NodePorts are bound to a VM-internal address; Windows reaches the console through an SSH tunnel on 127.0.0.1. The VM uses the Hyper-V Default Switch (NAT, not reachable from the LAN). SSH is key-only.
- No passwords, tokens or secrets in the source tree. Generated secrets (database password, WireGuard keys, SSH key) are created at runtime and stay on the machine.
- Downloads: HTTPS only; the Ubuntu image is checked against the published SHA256SUMS; Helm against its published checksum; the Kube-OVN install script is fetched from an immutable release tag and its hash recorded.

## Reporting a vulnerability

Please open a private security advisory on GitHub (Security → Report a vulnerability) rather than a public issue.
