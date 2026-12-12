# Windows one-click install

| Script | Purpose | Needs admin |
| --- | --- | --- |
| `Check-Environment.ps1` | Read-only checks (Windows 11 edition/build, virtualization, CPU, RAM, disk, Hyper-V, OpenSSH, existing VM) | No |
| `Install-CloudLab.ps1 [-Profile Lite\|Standard\|Full] [-WithKubeVirt]` | Full install, resumable and idempotent | Yes (asks, UAC) |
| `Start-CloudLab.ps1` / `Start-CloudLab.bat` | Start VM, wait for health, open tunnel on 127.0.0.1:18080, open browser | Only if not in Hyper-V Administrators |
| `Stop-CloudLab.ps1 [-TurnOff]` | Close tunnel, shut the VM down (data kept) | Same as Start |
| `Update-CloudLab.ps1` | `git pull --ff-only` (asks), resync sources, re-run provisioning and checks | Yes |
| `Uninstall-CloudLab.ps1` | Remove only CloudLab's VM, disks, shortcut, data folder — each after confirmation | Yes |

## Profiles

| Profile | VM RAM | vCPU | Dynamic disk | Notes |
| --- | --- | --- | --- | --- |
| Lite | 8 GB | 4 | 80 GB | Core labs |
| Standard (default) | 16 GB | 6 | 150 GB | All core labs, most optional components |
| Full | 24 GB | 8 | 200 GB | With `-WithKubeVirt`: nested virtualization for lesson 28 |

## Install steps (state in `%LOCALAPPDATA%\CloudLab\state.json`, logs in `...\logs`)

1. `preflight` — environment check (always).
2. `hyperv` — enable Microsoft-Hyper-V-All after confirmation; reboot, then run again.
3. `hvadmins` — optionally add you to *Hyper-V Administrators* (no UAC for start/stop).
4. `sshkey` — dedicated ed25519 key in `%LOCALAPPDATA%\CloudLab\ssh`.
5. `image` — download the Ubuntu 24.04 cloud image over HTTPS and verify SHA256SUMS.
6. `disk` — convert qcow2 → VHD (built-in converter) → dynamic VHDX, resize to the profile size.
7. `seed` — cloud-init NoCloud ISO (user `cloudlab`, key-only SSH, stable address 192.168.254.10).
8. `vm` — create the Gen2 VM on the Default Switch after confirmation (notes mark it as CloudLab-owned).
9. `boot` — start, discover the address (Hyper-V KVP or `<name>.mshome.net`), wait for cloud-init.
10. `sync` — copy sources into `/opt/cloudlab/src`.
11. `provision` — `scripts/linux/provision.sh`: containerd, Kubernetes, Helm, Kube-OVN, storage, console.
12. `verify` — `cloudlab doctor`.
13. `shortcut` — desktop shortcut to `Start-CloudLab.bat`.

Exit code 3010 means "Hyper-V enabled, restart Windows and run again".

## What is never touched

Existing Kubernetes clusters and kubeconfigs on Windows, Docker Desktop, WSL distributions, other Hyper-V VMs and virtual switches, Windows networking (the VM uses the existing Default Switch). The uninstaller leaves Hyper-V enabled.

> Status: the install steps through provisioning and `cloudlab doctor` were verified on one Windows 11 Pro machine
> (Hyper-V, Standard profile), as were Start/Stop (elevated). Update/Uninstall and the uninterrupted final steps are not yet verified —
> see IMPLEMENTATION_STATUS.md.
