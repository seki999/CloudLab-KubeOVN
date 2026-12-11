---
id: 21
slug: wireguard-vpn
stage: 4
title: Site-to-Site VPN：WireGuard 与 MTU
titleEn: Site-to-site VPN with WireGuard and MTU
titleJa: サイト間 VPN：WireGuard と MTU
minutes: 70
osi: [3, 4]
objectives:
  - 用 WireGuard 在两个隔离环境之间建立加密隧道
  - 理解 VPN 封装开销与 MTU / MSS 问题
  - 对比云厂商托管 IPsec VPN 与 WireGuard
prerequisites:
  - Lesson 15
glossary:
  - { zh: 虚拟专用网络, en: VPN, ja: VPN, desc: 在公共网络上建立的加密私有隧道 }
  - { zh: 最大报文段长度, en: MSS, ja: MSS, desc: TCP 报文段数据部分的最大长度 }
  - { zh: 路径 MTU 发现, en: PMTUD, ja: PMTUD, desc: 通过 ICMP Fragmentation Needed 发现路径最小 MTU }
quiz:
  - q: WireGuard 默认使用什么协议？
    options: [TCP 443, UDP（常用 51820）, ESP, GRE]
    answer: 1
    explain: WireGuard 只使用 UDP。
  - q: 隧道 MTU 1420，客户端发送 1500 字节且 DF=1 的包会？
    options: [正常, 被丢弃并返回 ICMP Fragmentation Needed（若未被过滤）, 自动加密压缩, 变为 TCP]
    answer: 1
    explain: 超过 MTU 且禁止分片时丢弃；若 ICMP 被拦截则形成"黑洞"。
  - q: 云厂商的托管 Site-to-Site VPN 通常使用？
    options: [WireGuard, IPsec (IKEv2), OpenVPN, SSH]
    answer: 1
    explain: AWS/OCI/Azure/GCP 的托管 VPN 均为 IPsec；WireGuard 是本地实验的开源替代。
references:
  - { title: WireGuard, url: "https://www.wireguard.com/" }
  - { title: AWS Site-to-Site VPN, url: "https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html" }
  - { title: RFC 1191 PMTUD, url: "https://www.rfc-editor.org/rfc/rfc1191" }
liveLab: true
---

## 技术原理

WireGuard 使用 Curve25519 密钥对，每个 peer 由公钥标识，`AllowedIPs` 同时充当路由表和访问控制。封装开销约 60 字节（IPv4），因此隧道 MTU 常设为 1420。

云厂商托管 VPN 使用 IPsec，CloudLab 用 WireGuard 作为**功能对应的开源实现**，两者协议不兼容。模拟器中 `vpn-azure`、`vpn-gcp` 的 MTU 为 1400，用于演示 MTU 问题。

## 实际使用场景

- 没有专线时，用 VPN 连接本地机房与云。
- 作为专线的备份路径。

## 环境准备

CloudLab 集群（节点内核需支持 WireGuard，Ubuntu 24.04 内核内置）。`manifests/wg.yaml` 创建两个带 `NET_ADMIN` 能力的 Pod，WireGuard 接口只存在于 Pod 的网络命名空间中。密钥在 Pod 内运行时生成，**不保存在仓库中**。

## 操作命令

```bash
kubectl apply -f labs/21-wireguard-vpn/manifests/wg.yaml
kubectl -n cl-vpn wait --for=condition=Ready pod --all --timeout=180s
bash labs/21-wireguard-vpn/setup-tunnel.sh
kubectl -n cl-vpn exec cl-wg-a -- wg show
kubectl -n cl-vpn exec cl-wg-a -- ping -c 3 172.31.255.2
kubectl -n cl-vpn exec cl-wg-a -- ping -c 2 -M do -s 1392 172.31.255.2
kubectl -n cl-vpn exec cl-wg-a -- ping -c 2 -M do -s 1472 172.31.255.2
```

## 配置文件

脚本为每个 Pod 生成等价于以下的配置（私钥只存在于 Pod 内存中）：

```ini
[Interface]
PrivateKey = <generated in pod>
Address = 172.31.255.1/30
ListenPort = 51820
MTU = 1420

[Peer]
PublicKey = <peer public key>
Endpoint = <peer pod IP>:51820
AllowedIPs = 172.31.255.2/32
```

## 命令解释

- `wg genkey | wg pubkey`：生成私钥与公钥。
- `AllowedIPs`：允许从该 peer 收到的源地址，同时决定发往哪些地址时使用该 peer。
- `ping -M do -s 1392`：禁止分片，1392 + 28 = 1420 字节，恰好等于隧道 MTU。

## 预期执行结果

```text
peer: k2b...=
  endpoint: 10.16.0.31:51820
  latest handshake: 3 seconds ago
  transfer: 1.2 KiB received, 1.5 KiB sent
...
ping: sendto: Message too long     # 1472 字节探测
```

## 自动化验证

```bash
bash labs/21-wireguard-vpn/verify.sh
```

## 常见错误

- `AllowedIPs` 写错：握手成功但流量不通。
- 隧道 MTU 设为 1500：大包静默丢失（故障场景 mtu-mismatch）。
- 节点内核没有 WireGuard 模块：`ip link add wg0 type wireguard` 报 `Unknown device type`。

## 故障排查

```bash
kubectl -n cl-vpn exec cl-wg-a -- wg show wg0 latest-handshakes
kubectl -n cl-vpn exec cl-wg-a -- ip -d link show wg0
kubectl -n cl-vpn exec cl-wg-a -- tcpdump -ni eth0 udp port 51820 -c 5
```

## 课后练习

1. 在 TCP 场景中使用 `iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu` 的意义是什么？
2. 在模拟器中把 Packet Journey 的包大小改为 1500 访问 Azure，记录丢包原因。

## 实验清理

```bash
kubectl delete ns cl-vpn
```
