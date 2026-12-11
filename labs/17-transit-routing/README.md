---
id: 17
slug: transit-routing
stage: 3
title: 中转网关：Transit Gateway 与 DRG
titleEn: Transit routing with TGW and DRG
titleJa: トランジットルーティング：TGW と DRG
minutes: 60
osi: [3]
objectives:
  - 理解 Hub-and-Spoke 拓扑与中转网关路由表
  - 区分 VPC 路由表与网关路由表
  - 对比 AWS Transit Gateway、OCI DRG、Azure Virtual WAN、GCP NCC
prerequisites:
  - Lesson 16
glossary:
  - { zh: 中转网关, en: Transit Gateway, ja: Transit Gateway, desc: 连接多个 VPC 和本地网络的区域级路由器 }
  - { zh: 动态路由网关, en: DRG, ja: DRG, desc: OCI 中连接 VCN、FastConnect 与 VPN 的虚拟路由器 }
  - { zh: 挂载, en: Attachment, ja: アタッチメント, desc: VPC、VPN 或专线与中转网关的连接 }
quiz:
  - q: 与全互联 Peering 相比，中转网关的主要优势是？
    options: [带宽更高, 连接数从 N(N-1)/2 降到 N，并支持传递路由, 免费, 不需要路由表]
    answer: 1
    explain: Hub-and-Spoke 只需每个 VPC 一个挂载，且网关可以在挂载之间转发。
  - q: VPC 子网要通过 TGW 访问其他 VPC，需要？
    options: [仅 TGW 路由表, 子网路由表指向 TGW，且 TGW 路由表指向目的挂载, 只需 Peering, DNS 记录]
    answer: 1
    explain: 两级路由：VPC 路由表 → TGW，TGW 路由表 → 目的挂载。
  - q: OCI 中对应 Transit Gateway 角色的是？
    options: [Internet Gateway, DRG, Service Gateway, NAT Gateway]
    answer: 1
    explain: OCI DRG（升级版）支持多 VCN 挂载与路由表。
references:
  - { title: AWS Transit Gateway, url: "https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html" }
  - { title: OCI DRG, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingDRGs.htm" }
  - { title: Azure Virtual WAN, url: "https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about" }
  - { title: Google Network Connectivity Center, url: "https://cloud.google.com/network-connectivity/docs/network-connectivity-center" }
diagram: multi-cloud
---

## 技术原理

中转网关是一个拥有**自己路由表**的路由器。数据包路径：

```text
i-aws-app → rt-aws-private: 10.0.0.0/8 → tgw-aws
tgw-aws 路由表: 10.20.0.0/16 → dx-tokyo (BGP, metric 10)
dx-tokyo → drg-oci 路由表: 10.20.0.0/16 → vpc-oci 挂载
vpc-oci: local → i-oci-app
```

CloudLab 中 TGW / DRG / DX 是 **Virtual WAN 教学抽象**：模拟器实现了路由查找、BGP 选路和故障，但不模拟厂商的配额、计费、Route Propagation 细节。真实集群中对应关系为：Kube-OVN VPC 静态路由 + FRRouting 路由器 Pod。

## 实际使用场景

- 数十个 VPC 互联，并统一出口到本地数据中心。
- 通过多张网关路由表实现隔离（例如 prod 与 dev 不互通）。

## 环境准备

浏览器：Topology 页面加载 multi-cloud 预设。

## 操作命令

1. Gateways → `tgw-aws`：查看路由表。
2. Packet Journey：`i-aws-app` → `10.20.2.10` TCP 8080，确认路径经过 `tgw-aws → dx-tokyo → drg-oci`。
3. 在 TGW 路由表中删除 10.20.0.0/16，观察 `NO_ROUTE` 出现在哪一跳。

## 配置文件

导出 JSON 中网关路由表的片段：

```json
{
  "id": "tgw-aws",
  "type": "tgw",
  "routes": [
    { "destination": "10.10.0.0/16", "target": { "type": "vpc", "id": "vpc-aws" } },
    { "destination": "10.20.0.0/16", "target": { "type": "gateway", "id": "dx-tokyo" }, "origin": "bgp", "metric": 10 },
    { "destination": "10.20.0.0/16", "target": { "type": "gateway", "id": "dx-osaka" }, "origin": "bgp", "metric": 20 }
  ]
}
```

## 命令解释

- `target.type: vpc`：交给某个 VPC 挂载。
- `target.type: gateway`：交给下一段 WAN（专线、VPN）。
- 两条相同前缀的 BGP 路由按 metric 选择，主线路故障时自动撤销。

## 预期执行结果

Packet Journey 显示 6–8 跳，经 `dx-tokyo`，延迟约为两侧链路延迟之和。

## 自动化验证

在 Troubleshooting 中完成 `missing-route` 和 `wrong-default-route` 场景。

## 常见错误

- 只配了 TGW 路由，没改子网路由表。
- 回程路由缺失：DRG 路由表没有指向 AWS 的路由。

## 故障排查

逐跳检查：源子网路由表 → 网关路由表 → 下一个网关路由表 → 目的 VPC → 回程同理。Packet Journey 的每一跳都列出匹配的路由与候选路由。

## 课后练习

1. 画出 Azure 应用访问 GCP 函数的路径，并在 Packet Journey 中验证。
2. 设计一张"隔离"路由表，让 Azure 无法访问 GCP。

## 实验清理

打开 **Overview**，点击 **重置为预设拓扑**，恢复 multi-cloud 预设（修改前建议在 Topology 页面保存快照或导出 JSON）。本课只修改浏览器中的模拟拓扑，不涉及真实资源。
