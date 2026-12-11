---
id: 3
slug: containers
stage: 1
title: 容器与 containerd
titleEn: Containers and containerd
titleJa: コンテナと containerd
minutes: 50
osi: [7]
objectives:
  - 理解镜像、容器、命名空间与 cgroup 的关系
  - 使用 nerdctl / crictl 操作 containerd
  - 理解 Kubernetes 为什么通过 CRI 使用 containerd
prerequisites:
  - Lesson 2
glossary:
  - { zh: 容器运行时, en: Container runtime, ja: コンテナランタイム, desc: 负责拉取镜像并创建容器进程的组件，例如 containerd }
  - { zh: 控制组, en: cgroup, ja: cgroup, desc: Linux 内核的资源限制机制，限制 CPU、内存等 }
  - { zh: 容器运行时接口, en: CRI, ja: CRI, desc: kubelet 与容器运行时之间的 gRPC 接口 }
quiz:
  - q: Kubernetes kubelet 通过什么接口调用 containerd？
    options: [CNI, CRI, CSI, OCI Distribution]
    answer: 1
    explain: CRI 是容器运行时接口；CNI 是网络插件接口。
  - q: 限制容器内存使用的内核机制是？
    options: [namespace, cgroup, iptables, seccomp]
    answer: 1
    explain: cgroup 负责资源限制，namespace 负责隔离视图。
  - q: crictl 的主要用途是？
    options: [构建镜像, 调试 CRI 运行时中的 Pod 与容器, 管理 Helm Chart, 配置 OVN]
    answer: 1
    explain: crictl 是面向 CRI 的调试工具，常用于节点排错。
references:
  - { title: containerd, url: "https://containerd.io/docs/" }
  - { title: crictl, url: "https://kubernetes.io/docs/tasks/debug/debug-cluster/crictl/" }
---

## 技术原理

容器是一个被隔离的进程：

- **namespace** 提供隔离视图（pid、net、mnt、uts、ipc、user）。
- **cgroup** 提供资源限制。
- **镜像** 是分层的只读文件系统（OCI Image），容器在其上增加可写层。

Kubernetes 不直接创建容器：kubelet 通过 **CRI** 调用 containerd，containerd 再通过 runc 创建进程；Pod 的网络由 **CNI**（本平台为 Kube-OVN）配置。

## 实际使用场景

- 节点上 Pod 卡在 `ContainerCreating` 时，用 `crictl` 查看容器与镜像状态。
- 云厂商的托管 Kubernetes（EKS / OKE / AKS / GKE）都使用 containerd。

## 环境准备

CloudLab 虚拟机已安装 containerd（安装脚本固定版本）。`nerdctl` 为可选工具，不默认安装。

## 操作命令

```bash
sudo crictl info | head -20
sudo crictl pods
sudo crictl ps -a
sudo crictl images
sudo ctr -n k8s.io images ls | head
```

## 配置文件

`/etc/containerd/config.toml` 中与 Kubernetes 相关的关键项：

```toml
[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.runc.options]
  SystemdCgroup = true
```

`SystemdCgroup = true` 必须与 kubelet 的 `cgroupDriver: systemd` 一致。

## 命令解释

- `crictl pods`：列出 CRI 视角的 Pod Sandbox。
- `crictl ps -a`：列出所有容器，包括已退出的。
- `ctr -n k8s.io`：containerd 原生客户端，Kubernetes 的镜像位于 `k8s.io` 命名空间。

## 预期执行结果

```text
POD ID         CREATED       STATE   NAME                         NAMESPACE
5c1d...        2 hours ago   Ready   kube-ovn-cni-xxxxx           kube-system
```

## 自动化验证

```bash
./cloudlab doctor   # 检查 containerd 服务状态与 SystemdCgroup 设置
```

## 常见错误

- cgroup 驱动不一致导致 kubelet 反复重启。
- 镜像仓库无法访问导致 `ImagePullBackOff`（见故障场景 imagepull）。

## 故障排查

```bash
systemctl status containerd
journalctl -u containerd --since "10 min ago"
sudo crictl logs <container-id>
```

## 课后练习

1. 找到 kube-ovn-cni 容器的 PID，并用 `lsns -p <pid>` 查看它使用的 namespace。
2. 解释为什么在节点上用 `crictl rm` 删除 Pod 容器后，Kubernetes 会重新创建它。

## 实验清理

本课只执行查询命令，没有创建任何资源，无需清理。如果在课后练习中创建了额外对象，请为其添加 `cloudlab.io/managed=true` 标签，并用 `kubectl delete <kind> -l cloudlab.io/managed=true -n <namespace>` 删除。
