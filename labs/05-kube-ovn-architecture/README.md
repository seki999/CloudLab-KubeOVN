---
id: 5
slug: kube-ovn-architecture
stage: 1
title: Kube-OVN 架构与安装
titleEn: Kube-OVN architecture and installation
titleJa: Kube-OVN のアーキテクチャとインストール
minutes: 80
osi: [2, 3]
objectives:
  - 理解 OVN 北向/南向数据库、ovn-controller、OVS 的分工
  - 理解 Kube-OVN 的 Vpc、Subnet、IP CRD
  - 确认 Kube-OVN 是实验集群唯一的 CNI
prerequisites:
  - Lesson 4
glossary:
  - { zh: 逻辑交换机, en: Logical switch, ja: 論理スイッチ, desc: OVN 中的二层网络抽象，对应 Kube-OVN Subnet }
  - { zh: 逻辑路由器, en: Logical router, ja: 論理ルーター, desc: OVN 中的三层路由抽象，对应 Kube-OVN Vpc }
  - { zh: Geneve 隧道, en: Geneve tunnel, ja: Geneve トンネル, desc: 节点之间封装 Overlay 流量的 UDP 隧道（6081 端口） }
  - { zh: 容器网络接口, en: CNI, ja: CNI, desc: kubelet 调用的网络插件接口 }
quiz:
  - q: Kube-OVN 的 Subnet 在 OVN 中对应？
    options: [逻辑路由器, 逻辑交换机, 负载均衡器, ACL]
    answer: 1
    explain: 每个 Subnet 是一个 OVN Logical Switch，连接到所属 Vpc 的 Logical Router。
  - q: 为什么实验集群只能有一个 CNI？
    options: [节省内存, 多个 CNI 会争夺 Pod 网络配置导致冲突, Kubernetes 不允许安装第二个, Kube-OVN 收费]
    answer: 1
    explain: 多个主 CNI 会互相覆盖 Pod 网络。Multus 等附加网络除外。
  - q: 把逻辑配置翻译成 OpenFlow 规则下发到 OVS 的组件是？
    options: [ovn-northd, ovn-controller, kube-ovn-controller, kubelet]
    answer: 1
    explain: ovn-northd 把北向库翻译为南向逻辑流，ovn-controller 在每个节点把逻辑流转为 OpenFlow。
references:
  - { title: Kube-OVN Architecture, url: "https://kubeovn.github.io/docs/stable/en/reference/architecture/" }
  - { title: Kube-OVN One-Click Installation, url: "https://kubeovn.github.io/docs/stable/en/start/one-step-install/" }
  - { title: OVN Architecture, url: "https://www.ovn.org/support/dist-docs/ovn-architecture.7.html" }
liveLab: true
---

## 技术原理

Kube-OVN 在 OVN/OVS 之上为 Kubernetes 提供网络：

```text
kube-ovn-controller ──写入──> OVN Northbound DB (逻辑交换机/路由器/ACL)
                                   │ ovn-northd
                                   ▼
                              OVN Southbound DB (逻辑流)
                                   │ ovn-controller (每个节点)
                                   ▼
                              Open vSwitch (OpenFlow) ── Geneve 隧道 ── 其他节点
kube-ovn-cni (每个节点) ── 为 Pod 创建 veth 并接入 br-int
```

- `Vpc` CRD → OVN Logical Router；默认 VPC 为 `ovn-cluster`。
- `Subnet` CRD → Logical Switch，可绑定 Namespace；默认子网 `ovn-default`。
- `IP` CRD 记录每个 Pod 的地址分配。

## 实际使用场景

- 需要在 Kubernetes 中提供类似公有云 VPC 的多租户隔离网络。
- 需要固定 Pod IP、子网级 ACL、VPC NAT 网关或 BGP 发布 Pod 网段。

## 环境准备

安装脚本已在虚拟机中用 Kube-OVN 官方 `install.sh`（固定 release tag，见 `infrastructure/versions.env`）安装 Kube-OVN。kubeadm 初始化时没有安装其他 CNI。

## 操作命令

```bash
kubectl -n kube-system get pods -l app=kube-ovn-controller
kubectl -n kube-system get pods -o wide | grep -E 'ovn|ovs'
kubectl get vpc
kubectl get subnet
kubectl ko exec nbctl -- show | head -40
kubectl ko exec sbctl -- show
ls /etc/cni/net.d/
```

## 配置文件

`infrastructure/versions.env` 中传给 `install.sh` 的关键设置：

```bash
KUBEOVN_VERSION=v1.17.0
KUBEOVN_POD_CIDR=10.16.0.0/16
KUBEOVN_POD_GATEWAY=10.16.0.1
KUBEOVN_SVC_CIDR=10.96.0.0/12
KUBEOVN_JOIN_CIDR=100.64.0.0/16
```

注意 CloudLab 的教学 CIDR（10.10/16、10.20/16 ...）不与 POD_CIDR、SVC_CIDR、JOIN_CIDR 重叠。

## 命令解释

- `kubectl ko`：Kube-OVN 提供的 kubectl 插件，`kubectl ko exec nbctl -- ...` / `exec sbctl -- ...` 直接查询 OVN 数据库（Kube-OVN v1.17 起的语法）。
- `/etc/cni/net.d/`：应只有 Kube-OVN 的配置文件（`01-kube-ovn.conflist`）。

## 预期执行结果

```text
NAME          ENABLEEXTERNAL   ENABLEBFD   STANDBY   SUBNETS
ovn-cluster   false            false       true      ["join","ovn-default"]

NAME          PROVIDER   VPC           PROTOCOL   CIDR            PRIVATE   NAT
join          ovn        ovn-cluster   IPv4       100.64.0.0/16   false     false
ovn-default   ovn        ovn-cluster   IPv4       10.16.0.0/16    false     true
```

## 自动化验证

```bash
bash labs/05-kube-ovn-architecture/verify.sh
```

脚本检查 Kube-OVN 组件就绪、默认 VPC 存在，并且 `/etc/cni/net.d` 中没有其他 CNI。

## 常见错误

- 安装前已有 Flannel / Calico：两个 CNI 冲突，Pod 网络异常。CloudLab 只在全新专用集群上安装。
- 节点间 UDP 6081 被防火墙拦截：跨节点 Pod 不通。
- POD_CIDR 与宿主机网络重叠：节点无法访问部分外部地址。

## 故障排查

```bash
kubectl ko diagnose cluster
kubectl -n kube-system logs deploy/kube-ovn-controller --tail=50
kubectl ko trace pod/<pod> -n <namespace> --target <dst-ip> --protocol icmp
```

## 课后练习

1. 用 `kubectl ko exec nbctl -- lr-list` 和 `ls-list` 找出 ovn-default 对应的逻辑交换机。
2. 创建一个 Pod，用 `kubectl get ip` 找到它的 IP 记录。
3. 在 Topology 页面中找到与 OVN 逻辑路由器对应的模拟 VPC。

## 实验清理

本课只读，无需清理。卸载 Kube-OVN 只能通过 `Uninstall-CloudLab.ps1` 删除整个实验虚拟机，不要在其他集群上运行 Kube-OVN 的清理脚本。
