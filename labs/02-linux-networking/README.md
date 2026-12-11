---
id: 2
slug: linux-networking
stage: 1
title: Linux 网络基础
titleEn: Linux networking fundamentals
titleJa: Linux ネットワーク基礎
minutes: 60
osi: [1, 2, 3]
objectives:
  - 使用 ip 命令查看接口、地址、路由与邻居表
  - 用 network namespace 和 veth 搭建两台"虚拟主机"
  - 理解默认网关与路由查找
prerequisites:
  - Lesson 1
glossary:
  - { zh: 网络命名空间, en: Network namespace, ja: ネットワーク名前空間, desc: Linux 内核提供的独立网络栈，容器与 Pod 的网络隔离基础 }
  - { zh: 虚拟以太网对, en: veth pair, ja: veth ペア, desc: 成对出现的虚拟网卡，一端发出的帧从另一端收到 }
  - { zh: 默认网关, en: Default gateway, ja: デフォルトゲートウェイ, desc: 路由表中 0.0.0.0/0 的下一跳 }
quiz:
  - q: 哪条命令显示路由表？
    options: [ip link, ip route, ip neigh, ss -lnt]
    answer: 1
    explain: ip route 显示内核 FIB 中的路由条目。
  - q: veth pair 的作用是？
    options: [加密流量, 连接两个网络命名空间, 替代路由器, 分配 IP 地址]
    answer: 1
    explain: veth 的两端可以放在不同的 namespace 中，从而连接它们。
  - q: 目标地址不匹配任何更具体路由时会使用？
    options: [丢弃, 默认路由 0.0.0.0/0, ARP 广播, 环回接口]
    answer: 1
    explain: 0.0.0.0/0 的前缀最短，在没有更具体匹配时被选中。
references:
  - { title: ip-route(8), url: "https://man7.org/linux/man-pages/man8/ip-route.8.html" }
  - { title: ip-netns(8), url: "https://man7.org/linux/man-pages/man8/ip-netns.8.html" }
liveLab: true
---

## 技术原理

Linux 网络栈由以下部分组成：

- **接口 (link)**：物理网卡、veth、bridge、tun 等，对应 OSI L1/L2。
- **地址 (addr)**：配置在接口上的 IP 和前缀长度。
- **路由 (route)**：按最长前缀匹配选择出接口和下一跳。
- **邻居 (neigh)**：IP → MAC 的 ARP 缓存。

每个 network namespace 拥有独立的一套接口、路由和 iptables。容器与 Kubernetes Pod 就是靠它实现网络隔离的，Kube-OVN 再把每个 Pod 的 veth 接入 Open vSwitch。

## 实际使用场景

- 排查 Pod 内无法访问外网时，确认默认路由和 DNS。
- 云主机上多网卡时，用策略路由控制出口。
- 理解云中的"子网网关"其实就是路由表中的下一跳。

## 环境准备

在 CloudLab 虚拟机（或任意 Linux）中以 root 执行。实验只创建带 `cl-` 前缀的 namespace，不影响宿主机网络。

## 操作命令

```bash
sudo ip netns add cl-a
sudo ip netns add cl-b
sudo ip link add cl-veth-a type veth peer name cl-veth-b
sudo ip link set cl-veth-a netns cl-a
sudo ip link set cl-veth-b netns cl-b
sudo ip -n cl-a addr add 10.99.0.1/24 dev cl-veth-a
sudo ip -n cl-b addr add 10.99.0.2/24 dev cl-veth-b
sudo ip -n cl-a link set cl-veth-a up
sudo ip -n cl-b link set cl-veth-b up
sudo ip netns exec cl-a ping -c 3 10.99.0.2
sudo ip -n cl-a route
sudo ip -n cl-a neigh
```

## 配置文件

本课没有持久配置文件，命令只修改内存中的内核状态。持久化可使用 netplan：

```yaml
network:
  version: 2
  ethernets:
    eth0:
      dhcp4: true
```

## 命令解释

- `ip netns add`：创建新的网络命名空间。
- `ip link add ... type veth peer name ...`：创建一对 veth。
- `ip -n <ns>`：在指定 namespace 中执行 ip 命令。
- `ip neigh`：查看 ARP 学习到的 MAC 地址。

## 预期执行结果

```text
64 bytes from 10.99.0.2: icmp_seq=1 ttl=64 time=0.05 ms
10.99.0.0/24 dev cl-veth-a proto kernel scope link src 10.99.0.1
10.99.0.2 dev cl-veth-a lladdr 3a:... REACHABLE
```

## 自动化验证

```bash
bash labs/02-linux-networking/verify.sh
```

脚本检查两个 namespace 是否存在且能互相 ping 通。

## 常见错误

- 忘记 `link set up`：接口处于 DOWN 状态，ping 无响应。
- 两端地址不在同一网段：没有直连路由，返回 `Network is unreachable`。
- 在宿主机 namespace 中误删接口：本课所有命令都带 `-n` 或 `netns exec`，请勿省略。

## 故障排查

```bash
sudo ip -n cl-a link show        # 状态是否为 UP
sudo ip -n cl-a route get 10.99.0.2
sudo ip netns exec cl-a tcpdump -ni cl-veth-a icmp
```

## 课后练习

1. 在 cl-a 中添加默认路由 `ip -n cl-a route add default via 10.99.0.2`，然后 `ip route get 8.8.8.8` 观察结果。
2. 把 cl-b 的地址改为 10.98.0.2/24，解释为什么 ping 失败。
3. 用 Linux bridge 连接三个 namespace。

## 实验清理

```bash
sudo ip netns del cl-a
sudo ip netns del cl-b
```

删除 namespace 会同时删除其中的 veth 端点。
