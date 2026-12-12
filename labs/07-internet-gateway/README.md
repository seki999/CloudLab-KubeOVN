---
id: 7
slug: internet-gateway
stage: 2
title: Internet Gateway 与公网访问
titleEn: Internet gateway and public access
titleJa: インターネットゲートウェイとパブリックアクセス
minutes: 45
osi: [3]
objectives:
  - 理解实例访问 Internet 需要的三个条件：公网 IP、默认路由、安全规则
  - 区分 public 子网与 private 子网
  - 在 Packet Journey 中观察 IGW 的 1:1 NAT
prerequisites:
  - Lesson 6
glossary:
  - { zh: 互联网网关, en: Internet Gateway, ja: インターネットゲートウェイ, desc: VPC 与 Internet 之间的网关，为有公网 IP 的实例做 1:1 NAT }
  - { zh: 公网 IP, en: Public IP, ja: パブリック IP, desc: 可在 Internet 上路由的地址；本平台使用 RFC 5737 文档地址模拟 }
  - { zh: 默认路由, en: Default route, ja: デフォルトルート, desc: 0.0.0.0/0 }
quiz:
  - q: 实例在 public 子网但没有公网 IP，从 Internet 能访问它吗？
    options: [能, 不能]
    answer: 1
    explain: IGW 只为拥有公网 IP（或 EIP）的实例做 1:1 地址转换。
  - q: 使 public 子网成为 "public" 的关键是？
    options: [子网名称, 关联的路由表有 0.0.0.0/0 → IGW, 子网大小, 使用 /24]
    answer: 1
    explain: 子网是否公开由路由表决定，与名称无关。
  - q: 本平台用哪段地址模拟公网 IP？
    options: [10.0.0.0/8, RFC 5737 文档地址（如 203.0.113.0/24）, 100.64.0.0/10, 真实的 AWS 地址]
    answer: 1
    explain: 使用 RFC 5737 保留的文档地址，避免与真实 Internet 地址混淆。
references:
  - { title: AWS Internet gateways, url: "https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html" }
  - { title: OCI Internet Gateway, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingIGs.htm" }
  - { title: RFC 5737, url: "https://www.rfc-editor.org/rfc/rfc5737" }
browserLab: internet-gateway
diagram: aws-single
---

## 技术原理

一个实例要被 Internet 访问，需要同时满足：

1. VPC 挂载了 **Internet Gateway**。
2. 实例所在子网的路由表有 `0.0.0.0/0 → igw`。
3. 实例拥有 **公网 IP**（IGW 做 1:1 NAT：公网 IP ↔ 私网 IP）。
4. 安全组和 NACL 允许该流量。

数据包到达实例时，目的地址已经被 IGW 转换成私网地址，实例本身并不知道自己的公网 IP。

在 Kube-OVN 中，同样的能力由 VPC NAT 网关的 EIP / DNAT 或 OVN 的 `dnat_and_snat` 规则实现（见 Lesson 12）。

## 实际使用场景

- 对外提供 Web 服务的负载均衡器或 Web 服务器。
- 堡垒机：只开放 22 端口给管理员的 IP 段。

## 环境准备

浏览器：Lab Center → `internet-gateway`。实验初始状态缺少一个使 Web 服务器可被访问的条件。

## 操作命令

1. 打开 **Packet Journey**，源选择 Internet 客户端 `192.0.2.50`，目的 `203.0.113.10`，协议 HTTP。
2. 观察丢包原因（例如 `NO_ROUTE`、`NO_PUBLIC_IP` 或 `SG_INGRESS_DENY`）。
3. 在 **Route Tables** / **Instances** / **Security Groups** 中修复。
4. 重新运行并点击 **自动验证**。

## 配置文件

修复后的路由表（导出 JSON 中的片段）：

```json
{
  "id": "rt-aws-public",
  "routes": [
    { "destination": "10.10.0.0/16", "target": { "type": "local" } },
    { "destination": "0.0.0.0/0", "target": { "type": "gateway", "id": "igw-aws" } }
  ]
}
```

## 命令解释

Packet Journey 的每一跳显示：设备、决策（forward / nat / drop）、匹配的规则、NAT 前后地址和 OSI 层。IGW 一跳显示 `203.0.113.10 → 10.10.1.10`。

## 预期执行结果

```text
internet → igw-aws: DNAT 203.0.113.10 → 10.10.1.10
rt-aws-public: local route 10.10.0.0/16
sg-aws-web: allow tcp/80 from 0.0.0.0/0
i-aws-web: delivered, port 80 listening
return path: SNAT 10.10.1.10 → 203.0.113.10
```

## 自动化验证

点击 **自动验证**：引擎从 Internet 客户端发送 HTTP 请求，必须成功并经过 `igw-aws`。

## 常见错误

- 只加了路由没分配公网 IP：`NO_PUBLIC_IP`。
- 把数据库子网也指向 IGW：数据库暴露在 Internet。
- 安全组只允许 443，测试的是 80。

## 故障排查

在真实云中：检查路由表、公网 IP、SG、NACL、实例 OS 防火墙、监听端口。本地 Kube-OVN：

```bash
kubectl ko exec nbctl -- lr-nat-list <router>
kubectl ko trace pod/<pod> -n <ns> --target 8.8.8.8 --protocol icmp
```

## 课后练习

1. 去掉 Web 服务器的公网 IP，记录 Packet Journey 的丢包代码。
2. 从 `i-aws-web` 访问外部地址 `192.0.2.200`，观察出方向的 SNAT。

## 实验清理

浏览器实验：在 Lab 页面点击 **重新开始** 恢复初始拓扑，或点击顶部横幅的 **退出实验** 回到控制台工作区。实验工作区与控制台拓扑相互独立，本课不创建任何真实资源，无需清理集群。
