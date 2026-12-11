---
id: 12
slug: nat-gateway
stage: 2
title: NAT Gateway
titleEn: NAT gateway
titleJa: NAT ゲートウェイ
minutes: 50
osi: [3, 4]
objectives:
  - 让私有子网访问 Internet 而不暴露自身
  - 理解 SNAT、EIP 与 NAT 网关所在子网的路由
  - 了解 Kube-OVN VpcNatGateway 的组成
prerequisites:
  - Lesson 7
glossary:
  - { zh: 源地址转换, en: SNAT, ja: 送信元 NAT, desc: 把私网源地址替换为公网地址 }
  - { zh: 弹性 IP, en: Elastic IP, ja: Elastic IP, desc: 可在资源之间移动的固定公网地址 }
  - { zh: NAT 网关, en: NAT gateway, ja: NAT ゲートウェイ, desc: 为私有子网提供出方向 Internet 访问的托管网关 }
quiz:
  - q: NAT 网关应该放在哪个子网？
    options: [private 子网, public 子网（其路由表有 0.0.0.0/0 → IGW）, database 子网, 任意]
    answer: 1
    explain: NAT 网关自己需要经过 IGW 访问 Internet。
  - q: Internet 主机能否主动连接 NAT 网关后面的实例？
    options: [能, 不能]
    answer: 1
    explain: SNAT 只为出方向连接建立映射，未经请求的入方向流量被拒绝。
  - q: Kube-OVN VpcNatGateway 运行在什么里面？
    options: [内核模块, 一个专用 Pod（通过 Multus 连接外部网络）, kube-proxy, CoreDNS]
    answer: 1
    explain: VPC NAT 网关是一个 StatefulSet Pod，需要 Multus 和 ovn-vpc-nat-config ConfigMap。
references:
  - { title: AWS NAT gateways, url: "https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html" }
  - { title: Kube-OVN Custom VPC NAT, url: "https://kubeovn.github.io/docs/stable/en/vpc/vpc/" }
browserLab: nat-gateway
diagram: aws-single
---

## 技术原理

私有子网的出方向路径：

```text
i-aws-app (10.10.2.10) → rt-aws-private: 0.0.0.0/0 → nat-aws
nat-aws (在 public 子网, EIP 203.0.113.100): SNAT 10.10.2.10 → 203.0.113.100
rt-aws-public: 0.0.0.0/0 → igw-aws → Internet
```

返回流量通过 NAT 网关的连接跟踪表还原地址。没有映射的入方向连接被丢弃（模拟器中为 `INBOUND_NOT_ALLOWED`）。

Kube-OVN 的 `VpcNatGateway` 是一个运行 iptables 的 Pod，`IptablesEIP` / `IptablesSnatRule` / `IptablesDnatRule` CRD 配置其规则；需要 Multus 把它连接到外部网络。它是**可选组件**，不默认安装。

## 实际使用场景

- 私有子网中的应用服务器需要下载补丁、调用外部 API。
- 需要固定出口 IP 以便对方加白名单。

## 环境准备

浏览器：Lab Center → `nat-gateway`。

## 操作命令

1. Packet Journey：`i-aws-app` → `192.0.2.200` HTTPS，观察失败原因。
2. 修复 NAT 网关所在子网或私有路由表的默认路由。
3. 从 Internet `192.0.2.50` 访问 `203.0.113.100`，确认被拒绝。

## 配置文件

Kube-OVN 等价配置（需要 Multus 与外部网络，LIVE LAB 计划于 Phase 3 提供）：

```yaml
apiVersion: kubeovn.io/v1
kind: VpcNatGateway
metadata:
  name: cl-nat-aws
spec:
  vpc: cl-aws-tokyo
  subnet: cl-aws-public
  lanIp: 10.10.1.254
---
apiVersion: kubeovn.io/v1
kind: IptablesSnatRule
metadata:
  name: cl-snat-private
spec:
  eip: cl-eip-nat
  internalCIDR: 10.10.2.0/24
```

## 命令解释

- `lanIp`：NAT 网关在 VPC 内的地址，作为静态路由的下一跳。
- `IptablesSnatRule.internalCIDR`：哪些源地址做 SNAT。

## 预期执行结果

```text
rt-aws-private: 0.0.0.0/0 → nat-aws
nat-aws: SNAT 10.10.2.10 → 203.0.113.100
igw-aws: forward to Internet
return: conntrack DNAT 203.0.113.100 → 10.10.2.10
```

## 自动化验证

验证：私有应用访问外部 HTTPS 成功且经过 `nat-aws`；Internet 无法主动连接私有应用。

## 常见错误

- NAT 网关放在 private 子网：形成环路或 `NAT_MISCONFIGURED`。
- 数据库子网也指向 NAT：不必要的出方向访问。

## 故障排查

```bash
kubectl -n kube-system exec -it vpc-nat-gw-cl-nat-aws-0 -- iptables -t nat -L -n -v
kubectl get iptables-eips,iptables-snat-rules
```

## 课后练习

1. 为 OCI VCN 的私有子网确认 NAT 路径。
2. 解释 NAT 网关与 IGW 1:1 NAT 的区别。

## 实验清理

浏览器实验：在 Lab 页面点击 **重新开始** 恢复初始拓扑，或点击顶部横幅的 **退出实验** 回到控制台工作区。实验工作区与控制台拓扑相互独立，本课不创建任何真实资源，无需清理集群。
