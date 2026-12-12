# Third-party components and licenses

| Component | License | How CloudLab uses it |
| --- | --- | --- |
| Kube-OVN | Apache-2.0 | Lab cluster CNI (always) |
| Open vSwitch / OVN | Apache-2.0 | Part of Kube-OVN |
| Kubernetes, kubeadm | Apache-2.0 | Lab cluster |
| containerd | Apache-2.0 | Container runtime |
| Helm | Apache-2.0 | Optional component installs |
| Go toolchain (golang image) | BSD-3-Clause | Builds the LIVE LAB API inside the cluster (not shipped) |
| k8s.io/client-go, k8s.io/apimachinery | Apache-2.0 | Linked into the LIVE LAB API |
| sigs.k8s.io/yaml | MIT / BSD-3-Clause | Linked into the LIVE LAB API |
| distroless static (gcr.io/distroless) | Apache-2.0 | Base image that runs the LIVE LAB API binary |
| BusyBox (docker.io/library/busybox) | GPL-2.0 | Lab pods and LIVE LAB diagnostic probe pods (ping / nc / traceroute); used unmodified as a container image |
| local-path-provisioner | Apache-2.0 | PVCs for lessons |
| FRRouting | GPL-2.0-or-later | Container image in lesson 18 (not linked into CloudLab code) |
| WireGuard tools | GPL-2.0 | Alpine package inside lesson 21 pods |
| KubeVirt | Apache-2.0 | Optional, lesson 28 |
| ingress-nginx | Apache-2.0 | Optional, lesson 22 |
| Apache APISIX, Knative | Apache-2.0 | Optional, lesson 25 (manual in Phase 1) |
| Prometheus | Apache-2.0 | Optional, lesson 27 |
| Grafana | AGPL-3.0 | Optional separate deployment only; not bundled |
| Garage | AGPL-3.0 | Optional S3-compatible store (lesson 26) |
| SeaweedFS | Apache-2.0 | Optional S3-compatible store (lesson 26) |
| MinIO | AGPL-3.0; upstream changed binary/image distribution | Not used by default |
| DynamoDB Local | AWS license (not OSS) | Not used |
| PostgreSQL | PostgreSQL License | Lesson 26 |
| Ubuntu cloud image | Various (Canonical) | Lab VM OS |
| Vue, Vite, Pinia, vue-i18n, Vue Flow, markdown-it, js-yaml | MIT | Web console |

Cloud provider names are used descriptively. CloudLab does not use provider logos.
