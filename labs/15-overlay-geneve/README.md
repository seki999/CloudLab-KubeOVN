---
id: 15
slug: overlay-geneve
stage: 3
title: Overlay 网络：Geneve 与 Open vSwitch
titleEn: Overlay networking with Geneve and OVS
titleJa: オーバーレイネットワーク：Geneve と OVS
minutes: 60
osi: [2, 3, 4]
objectives:
  - 理解 Overlay 与 Underlay 的关系
  - 抓包观察 Geneve 封装
  - 计算封装开销与 MTU
prerequisites:
  - Lesson 5
glossary:
  - { zh: 叠加网络, en: Overlay, ja: オーバーレイ, desc: 在现有 IP 网络之上通过隧道构建的虚拟网络 }
  - { zh: 承载网络, en: Underlay, ja: アンダーレイ, desc: 承载隧道流量的物理或虚拟网络 }
  - { zh: 最大传输单元, en: MTU, ja: MTU, desc: 一个链路能传输的最大 IP 包大小 }
quiz:
  - q: Geneve 使用哪个 UDP 端口？
    options: ["4789", "6081", "179", "51820"]
    answer: 1
    explain: Geneve 为 UDP 6081；VXLAN 为 4789。
  - q: Underlay MTU 1500 时 Pod 的 MTU 应该？
    options: [大于 1500, 等于 1500, 小于 1500 以容纳封装头, 无所谓]
    answer: 2
    explain: Kube-OVN 默认把 Pod MTU 设为 Underlay MTU 减去 Geneve 开销（约 100 字节）。
  - q: OVS 中 Pod 接入的集成网桥名称是？
    options: [br-ex, br-int, docker0, cni0]
    answer: 1
    explain: Kube-OVN 的 Pod veth 接入 br-int。
references:
  - { title: RFC 8926 Geneve, url: "https://www.rfc-editor.org/rfc/rfc8926" }
  - { title: Kube-OVN MTU, url: "https://kubeovn.github.io/docs/stable/en/guide/setup-options/" }
  - { title: Open vSwitch, url: "https://docs.openvswitch.org/" }
liveLab: true
---

## 技术原理

跨节点 Pod 通信时，源节点的 OVS 把原始以太网帧封装为：

```text
外层 Ethernet | 外层 IP (节点 IP) | UDP 6081 | Geneve 头 (含 VNI/元数据) | 内层 Ethernet | 内层 IP (Pod IP) | ...
```

封装大约增加 50–100 字节，因此 Pod MTU 必须小于节点 MTU。Kube-OVN 在 Geneve 选项中携带逻辑端口信息，使 OVN 在目的节点直接确定出端口。

CloudLab 安装脚本创建的是单节点集群，同节点流量不经过隧道；观察 Geneve 封装需要自行加入第二个节点（多节点安装计划于后续阶段提供）。

## 实际使用场景

- 云 VPC 本质上也是 Overlay：AWS 使用自研封装，Azure 使用 VXLAN/NVGRE 类机制。
- 混合云 VPN 再叠一层封装时，MTU 问题最常见（Lesson 21）。

## 环境准备

任意两节点的专用 Kube-OVN 实验集群。使用默认单节点 CloudLab 集群时，只完成 OVS 检查与 MTU 部分。

## 操作命令

```bash
kubectl ko exec vsctl --node <node> -- show
kubectl ko exec ofctl --node <node> -- dump-flows br-int | head
ip link show genev_sys_6081
sudo tcpdump -ni eth0 udp port 6081 -c 5
kubectl exec <pod> -- cat /sys/class/net/eth0/mtu
```

## 配置文件

kube-ovn-cni 的 MTU 设置：

```yaml
# kube-ovn-cni DaemonSet 参数（install.sh 中的 MTU 变量）
args:
  - --mtu=1400   # 留空则根据网卡 MTU 自动计算
```

## 命令解释

- `kubectl ko exec vsctl --node <node> -- show`：查看节点 OVS 网桥和端口。
- `dump-flows br-int`：查看 OpenFlow 流表。
- `genev_sys_6081`：OVS 创建的 Geneve 隧道设备。

## 预期执行结果

```text
IP 192.168.1.11.52011 > 192.168.1.12.6081: Geneve, Flags [C], vni 0x2, options [...]: IP 10.16.0.5 > 10.16.0.9: ICMP echo request
```

## 自动化验证

```bash
kubectl exec <pod-a> -- ping -c 2 -M do -s 1372 <pod-b-ip>   # 1372 + 28 = 1400，应成功
kubectl exec <pod-a> -- ping -c 2 -M do -s 1472 <pod-b-ip>   # 应失败：超过 Pod MTU
```

## 常见错误

- Underlay 防火墙阻断 UDP 6081。
- 手动把 Pod MTU 改为 1500，导致大包被静默丢弃。

## 故障排查

```bash
kubectl ko trace pod/<pod> -n <ns> --target <dst-ip> --protocol icmp
kubectl -n kube-system logs ds/ovs-ovn | grep -i tunnel
```

## 课后练习

1. 计算 Geneve 外层头的总字节数（Ethernet 14 + IP 20 + UDP 8 + Geneve 8 + 选项）。
2. 在模拟器中运行 `mtu-mismatch` 故障场景。

## 实验清理

本课只执行查询命令，没有创建任何资源，无需清理。如果在课后练习中创建了额外对象，请为其添加 `cloudlab.io/managed=true` 标签，并用 `kubectl delete <kind> -l cloudlab.io/managed=true -n <namespace>` 删除。
