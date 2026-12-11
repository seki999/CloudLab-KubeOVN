# CloudLab-KubeOVN — Multi-Cloud Infrastructure Learning Platform

[中文](README.md) · [日本語](README.ja.md)

Learn AWS / OCI / Azure / GCP networking and cloud-native infrastructure locally with open-source components, centred on **Kube-OVN**. **No cloud account, no cost.**

> ⚠️ Not affiliated with Amazon Web Services, Oracle, Microsoft or Google. Provider names are used only to explain concept mappings; every local implementation is a **teaching equivalent** and is not API-compatible with the provider service.

## Run modes

| Mode | What it is | Status |
| --- | --- | --- |
| A. Browser simulation | GitHub Pages or `npm run dev`. A TypeScript engine computes routing, security groups, NACLs, NAT and packet paths. Marked **SIMULATION** | ✅ Implemented (Phase 1) |
| B. Local live lab | One-click Windows install of a Hyper-V VM + kubeadm + Kube-OVN; lesson manifests and the `cloudlab` CLI act on real resources. Marked **LIVE LAB** | 🟡 Scripts and manifests written, **not yet verified end-to-end on real hardware**; Go backend API not implemented |
| C. Hybrid | Design in the browser → Plan / Diff → confirm → Apply → Verify → Rollback / Destroy | ⏳ Phase 2 (needs the backend) |

[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) is the source of truth for what works.

## Quick start (browser)

```bash
npm ci
npm run dev
```

## Windows one-click install (live lab)

```powershell
.\Check-Environment.ps1
.\Install-CloudLab.ps1            # Standard: 16 GB RAM, 6 vCPU, 150 GB dynamic VHDX
.\Start-CloudLab.bat
```

Every administrator action asks first; the installer resumes after interruptions and never touches existing Kubernetes, Docker, WSL or other VMs. See [docs/windows-install.md](docs/windows-install.md).

Lesson bodies are currently written in Chinese; the UI is available in Chinese, English and Japanese.

License: [Apache-2.0](LICENSE).
