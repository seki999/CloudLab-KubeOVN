---
id: 18
slug: bgp-frrouting
stage: 3
title: BGP 与 FRRouting
titleEn: BGP with FRRouting
titleJa: BGP と FRRouting
minutes: 80
osi: [3, 4, 7]
objectives:
  - 理解 eBGP 邻居建立过程（Idle → Established）
  - 用 FRRouting 在两个 Pod 之间建立 BGP 并交换路由
  - 理解 AS_PATH、MED、Local Preference 与路由撤销
prerequisites:
  - Lesson 17
glossary:
  - { zh: 边界网关协议, en: BGP, ja: BGP, desc: 运行在 TCP 179 上的路径向量路由协议 }
  - { zh: 自治系统号, en: ASN, ja: AS 番号, desc: 标识一个路由域；64512–65534 为私有 ASN }
  - { zh: 路由撤销, en: Withdraw, ja: 経路の取り消し, desc: BGP 通知对端某前缀不再可达 }
quiz:
  - q: BGP 使用哪个传输层协议和端口？
    options: [UDP 179, TCP 179, TCP 443, UDP 520]
    answer: 1
    explain: BGP 通过 TCP 179 建立会话。
  - q: eBGP 邻居一直停留在 Active 状态，最可能的原因是？
    options: [路由太多, TCP 连接无法建立或 ASN / 地址配置错误, MED 太大, 前缀过长]
    answer: 1
    explain: Active 表示正在尝试建立 TCP 连接但失败。
  - q: AWS Direct Connect 中私有 ASN 的可用范围是？
    options: [1–1000, 64512–65534, 0–255, 任意]
    answer: 1
    explain: 16 位私有 ASN 范围为 64512–65534。
references:
  - { title: FRRouting BGP, url: "https://docs.frrouting.org/en/latest/bgp.html" }
  - { title: RFC 4271 BGP-4, url: "https://www.rfc-editor.org/rfc/rfc4271" }
  - { title: Kube-OVN BGP, url: "https://kubeovn.github.io/docs/stable/en/advance/with-bgp/" }
liveLab: true
---

## 技术原理

BGP 会话状态：Idle → Connect → Active → OpenSent → OpenConfirm → **Established**。建立后双方交换 UPDATE 消息（NLRI 与路径属性）。

选路的常用顺序（简化）：Weight（FRR 本地）→ Local Preference → 本地发起 → AS_PATH 最短 → Origin → MED 最小 → eBGP 优于 iBGP → IGP 代价。

专线（Direct Connect / FastConnect / ExpressRoute / Interconnect）都通过 eBGP 交换路由；CloudLab 用 FRRouting 容器模拟云端路由器与本地路由器。Kube-OVN 也可以用 BGP 把 Pod / Subnet 网段发布到外部路由器（kube-ovn-speaker，可选）。

## 实际使用场景

- 本地数据中心与云之间通过专线 + BGP 交换路由。
- 双专线主备：通过 AS_PATH prepend 或 MED 控制流量走向。

## 环境准备

CloudLab 集群；`manifests/frr.yaml` 创建 `cl-bgp` 命名空间与两个 FRR Pod（只在 Pod 网络命名空间内添加 NET_ADMIN 能力，不影响宿主机网络）。

## 操作命令

```bash
kubectl apply -f labs/18-bgp-frrouting/manifests/frr.yaml
kubectl -n cl-bgp wait --for=condition=Ready pod --all --timeout=180s
bash labs/18-bgp-frrouting/setup-peers.sh
kubectl -n cl-bgp exec cl-frr-cloud -c frr -- vtysh -c 'show bgp summary'
kubectl -n cl-bgp exec cl-frr-onprem -c frr -- vtysh -c 'show ip bgp'
```

## 配置文件

`cl-frr-cloud` 的配置（`setup-peers.sh` 会把 `PEER_IP` 替换为对端 Pod IP）：

```text
router bgp 64512
 bgp router-id 10.255.0.1
 no bgp ebgp-requires-policy
 neighbor PEER_IP remote-as 64600
 address-family ipv4 unicast
  network 10.10.0.0/16
 exit-address-family
```

## 命令解释

- `remote-as 64600`：对端 ASN，必须与对端 `router bgp` 一致。
- `no bgp ebgp-requires-policy`：FRR 8+ 默认要求 eBGP 配置策略，实验中关闭以简化。
- `network`：发布前缀（需要本地路由表存在该前缀，脚本在 Pod 内添加 blackhole 路由作为锚点）。

## 预期执行结果

```text
Neighbor        V   AS   MsgRcvd MsgSent  Up/Down State/PfxRcd
10.16.0.23      4 64600       12      12 00:01:03            1
```

## 自动化验证

```bash
bash labs/18-bgp-frrouting/verify.sh
```

检查双方会话 Established 且各收到 1 条前缀。

## 常见错误

- ASN 配置错误：`Bad Peer AS`（故障场景 asn-misconfig）。
- 忘记 `network` 对应的本地路由：前缀未发布（故障场景 bgp-not-advertised）。
- NetworkPolicy 或安全组拦截 TCP 179。

## 故障排查

```bash
kubectl -n cl-bgp exec cl-frr-cloud -c frr -- vtysh -c 'show bgp neighbors'
kubectl -n cl-bgp exec cl-frr-cloud -c frr -- vtysh -c 'show ip route'
kubectl -n cl-bgp logs cl-frr-cloud
```

## 课后练习

1. 在 cl-frr-onprem 上 `no network 10.20.0.0/16`，观察云端路由撤销。
2. 用 `route-map` 做 AS_PATH prepend，并解释对选路的影响。

## 实验清理

```bash
kubectl delete ns cl-bgp
```
