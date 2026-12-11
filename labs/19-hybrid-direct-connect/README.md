---
id: 19
slug: hybrid-direct-connect
stage: 4
title: 专线与混合云互联
titleEn: Dedicated lines and hybrid connectivity
titleJa: 専用線とハイブリッド接続
minutes: 60
osi: [1, 2, 3]
objectives:
  - 理解 Direct Connect / FastConnect / ExpressRoute / Cloud Interconnect 的共同结构
  - 在模拟器中通过东京专线连接 AWS 与 OCI
  - 理解物理链路、VLAN、BGP 三层关系
prerequisites:
  - Lesson 18
glossary:
  - { zh: 专线, en: Dedicated connection, ja: 専用線, desc: 不经过 Internet 的物理或托管私有连接 }
  - { zh: 虚拟接口, en: Virtual interface (VIF), ja: 仮想インターフェイス, desc: 专线上基于 VLAN 的逻辑连接，承载一个 BGP 会话 }
  - { zh: 主机托管设施, en: Colocation, ja: コロケーション, desc: 云厂商与客户路由器物理互联的机房 }
quiz:
  - q: 专线的一个 VIF 通常由什么区分？
    options: [MAC 地址, 802.1Q VLAN ID, TCP 端口, DNS 名称]
    answer: 1
    explain: 每个 VIF 使用独立的 VLAN，并在其上建立 BGP 会话。
  - q: OCI 对应 AWS Direct Connect 的服务是？
    options: [FastConnect, Site-to-Site VPN, DRG Attachment, Service Gateway]
    answer: 0
    explain: OCI FastConnect 通过 DRG 接入 VCN。
  - q: CloudLab 的 dx-tokyo 是什么？
    options: [真实专线, Virtual WAN 教学抽象（模拟延迟、MTU、BGP 与故障）, VPN 隧道, 物理网线]
    answer: 1
    explain: 所有 WAN 网关都是模拟对象，明确标注与真实服务的区别。
references:
  - { title: AWS Direct Connect, url: "https://docs.aws.amazon.com/directconnect/latest/UserGuide/Welcome.html" }
  - { title: OCI FastConnect, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/fastconnect.htm" }
  - { title: Azure ExpressRoute, url: "https://learn.microsoft.com/azure/expressroute/expressroute-introduction" }
  - { title: Google Cloud Interconnect, url: "https://cloud.google.com/network-connectivity/docs/interconnect" }
browserLab: hybrid-direct-connect
diagram: multi-cloud
---

## 技术原理

所有云专线的结构都类似：

```text
L1  物理光纤 / 交叉连接（Colocation 机房）
L2  802.1Q VLAN → 虚拟接口 (VIF / Virtual Circuit / Peering)
L3  BGP 会话交换路由 → 云侧网关 (DXGW/VGW, DRG, ER Gateway, Cloud Router)
```

CloudLab 中，`dx-tokyo` 与 `dx-osaka` 是两条模拟专线，参数包括延迟、MTU、状态和 BGP 路由。AWS 与 OCI 之间的"跨云专线"在现实中通常通过同一 Colocation 中的合作伙伴网络实现（例如 AWS 与 OCI 在东京的互联），CloudLab 只模拟其路由行为。

## 实际使用场景

- 金融、制造业把核心系统放在本地机房，通过专线访问云上应用。
- 多云：AWS 应用通过专线访问 OCI 上的 Oracle 数据库。

## 环境准备

浏览器：Lab Center → `hybrid-direct-connect`。

## 操作命令

1. Gateways 页面：检查 `tgw-aws` 与 `drg-oci` 的路由表。
2. 补全缺失的路由，使 `i-aws-app` 能经 `dx-tokyo` 访问 `i-oci-app:8080`。
3. Packet Journey 中查看每一跳的延迟累加。

## 配置文件

真实环境中 Terraform 创建 AWS 侧专线的私有 VIF（参考，未 apply）：

```hcl
resource "aws_dx_private_virtual_interface" "tokyo" {
  connection_id    = var.dx_connection_id
  name             = "cl-dx-tokyo"
  vlan             = 101
  address_family   = "ipv4"
  bgp_asn          = 64600
  dx_gateway_id    = aws_dx_gateway.main.id
}
```

## 命令解释

- `vlan`：该 VIF 在物理连接上使用的 VLAN。
- `bgp_asn`：客户侧（此处为 OCI 侧/合作伙伴）的 ASN。

## 预期执行结果

```text
i-aws-app → rt-aws-private → tgw-aws (10.20.0.0/16 via dx-tokyo, bgp m10)
dx-tokyo (latency 4 ms) → drg-oci (10.20.0.0/16 → vpc-oci) → i-oci-app :8080
```

## 自动化验证

验证要求连通且路径经过 `dx-tokyo`，并且返回路径同样可达。

## 常见错误

- 只配置单向：返回路径失败。
- 两条专线 metric 相同导致不确定选路。

## 故障排查

真实专线排查顺序：光功率/端口状态（L1）→ VLAN 与 ARP（L2）→ BGP 会话（L3/L4）→ 接收/发布的前缀 → 安全规则。

## 课后练习

1. 把 dx-tokyo 设置为 DOWN，观察 BGP 路由撤销后是否切换到 dx-osaka。
2. 为 Azure 增加一条模拟 ExpressRoute（类型 dxgw）并配置路由。

## 实验清理

浏览器实验：在 Lab 页面点击 **重新开始** 恢复初始拓扑，或点击顶部横幅的 **退出实验** 回到控制台工作区。实验工作区与控制台拓扑相互独立，本课不创建任何真实资源，无需清理集群。
