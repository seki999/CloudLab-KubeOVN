# Kube-OVN in the CloudLab lab cluster

`scripts/linux/provision.sh` installs Kube-OVN with the official `install.sh` from the
immutable release tag pinned in [`../versions.env`](../versions.env) (`KUBEOVN_VERSION`).
The SHA-256 of the downloaded script is recorded in `/var/lib/cloudlab/kube-ovn-install.sh.sha256`
inside the VM.

| Setting | Value | Why |
| --- | --- | --- |
| `POD_CIDR` | 10.16.0.0/16 | Kube-OVN default; does not overlap the course CIDRs 10.10–10.40/16 |
| `SVC_CIDR` | 10.96.0.0/12 | kubeadm default |
| `JOIN_CIDR` | 100.64.0.0/16 | Node ↔ Pod join network |
| Node address | 192.168.254.10 (dummy `cl0`) | Stable across Windows reboots (Default Switch DHCP changes) |

Kube-OVN is the **only** CNI: provisioning aborts if `/etc/cni/net.d` contains any other
CNI configuration. It never runs on clusters other than the dedicated lab VM.

`generated/` contains manifests produced by `npm run gen:examples` from the simulator
presets (Terraform Studio produces the same output in the browser).
