# Security

## Design rules

- The browser mode creates no real resources. API keys (AI tutor) are never persisted in the browser, the repository or GitHub Pages.
- The planned backend binds to 127.0.0.1 only and offers no arbitrary shell execution; inputs are validated; every change to real resources is written to an audit log; dangerous actions need explicit confirmation; Terraform apply/destroy only after the plan has been shown and confirmed.
- Real operations target only the dedicated lab cluster (kube context must start with `cloudlab`); production kubeconfigs are refused. Lab objects carry `cloudlab.io/managed=true`; deletion selects by that label and the CLI shows the objects and asks before deleting.
- Resource limits: ResourceQuota per lab namespace, requests/limits on every pod, VM size fixed by profile.
- Fault injection only inside dedicated lab namespaces / pod network namespaces; never on the host network. WireGuard and FRR run inside pods.
- No public exposure by default: NodePorts are bound to a VM-internal address; Windows reaches the console through an SSH tunnel on 127.0.0.1. The VM uses the Hyper-V Default Switch (NAT, not reachable from the LAN). SSH is key-only.
- No passwords, tokens or secrets in the source tree. Generated secrets (database password, WireGuard keys, SSH key) are created at runtime and stay on the machine.
- Downloads: HTTPS only; the Ubuntu image is checked against the published SHA256SUMS; Helm against its published checksum; the Kube-OVN install script is fetched from an immutable release tag and its hash recorded.

## Reporting a vulnerability

Please open a private security advisory on GitHub (Security → Report a vulnerability) rather than a public issue.
