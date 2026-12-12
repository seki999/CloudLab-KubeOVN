---
id: 10
slug: network-acl
stage: 2
title: 网络 ACL（无状态过滤）
titleEn: Network ACLs (stateless filtering)
titleJa: ネットワーク ACL（ステートレス）
minutes: 50
osi: [3, 4]
objectives:
  - 理解 NACL 的无状态特性与规则编号顺序
  - 为返回流量放行临时端口（ephemeral ports）
  - 将 NACL 映射到 Kube-OVN Subnet ACL
prerequisites:
  - Lesson 9
glossary:
  - { zh: 网络访问控制列表, en: Network ACL, ja: ネットワーク ACL, desc: 子网级、无状态、按编号顺序匹配的过滤规则 }
  - { zh: 无状态, en: Stateless, ja: ステートレス, desc: 不记录连接，入方向和出方向分别判断 }
  - { zh: 临时端口, en: Ephemeral ports, ja: エフェメラルポート, desc: 客户端发起连接时使用的随机源端口，通常 1024–65535 }
quiz:
  - q: NACL 规则的匹配顺序是？
    options: [按最具体匹配, 按规则编号从小到大，首个匹配生效, 全部规则求交集, 随机]
    answer: 1
    explain: 编号越小越先评估，第一条匹配的规则决定结果。
  - q: 只放行入方向 TCP 5432 而不放行出方向临时端口，会发生什么？
    options: [正常工作, 请求能到达，但响应被出方向规则丢弃, 请求被拒绝, 只影响 UDP]
    answer: 1
    explain: NACL 无状态，返回流量也需要显式放行。
  - q: Kube-OVN 中与 NACL 最接近的是？
    options: [SecurityGroup, Subnet.spec.acls, NetworkPolicy, Vpc.spec.policyRoutes]
    answer: 1
    explain: Subnet 的 acls 字段直接生成 OVN ACL，作用于整个逻辑交换机。
references:
  - { title: AWS Network ACLs, url: "https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html" }
  - { title: OCI Security Lists, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securitylists.htm" }
  - { title: Kube-OVN Subnet ACL, url: "https://kubeovn.github.io/docs/stable/en/guide/subnet/" }
browserLab: nacl-stateless
diagram: aws-single
---

## 技术原理

| | NACL | 安全组 |
| --- | --- | --- |
| 作用范围 | 子网 | 实例 / 网卡 |
| 状态 | 无状态 | 有状态 |
| 规则 | allow + deny，按编号顺序 | 仅 allow，全部求并集 |
| 默认 | 最后有隐式 deny | 未允许即拒绝 |

因为无状态，客户端访问数据库 5432 端口时：

- 入方向：`tcp 5432 from 10.10.2.0/24` 必须允许；
- 出方向：返回包的目的端口是客户端的临时端口，`tcp 1024-65535 to 10.10.2.0/24` 也必须允许。

OCI 的 Security List 支持有状态/无状态两种规则；Kube-OVN 的 Subnet ACL 生成 OVN ACL，可以选择 `allow-related`（有状态）或 `allow`（无状态）。

## 实际使用场景

- 数据库子网只允许来自应用子网的流量，作为安全组之外的第二道防线。
- 在子网级显式拒绝某个恶意网段。

## 环境准备

浏览器：Lab Center → `nacl-stateless`。

## 操作命令

1. Packet Journey：`i-aws-app` → `10.10.3.10` TCP 5432，观察 `return path` 失败。
2. **Network ACLs** → `acl-aws-db`：添加出方向规则放行临时端口。
3. 自动验证。

## 配置文件

生成的 Kube-OVN Subnet ACL（Terraform Studio → YAML 可查看完整结果）：

```yaml
spec:
  acls:
    - action: allow-related
      direction: to-lport
      match: ip4.src == 10.10.2.0/24 && tcp.dst == 5432
      priority: 2900
    - action: drop
      direction: to-lport
      match: ip4
      priority: 1000
```

## 命令解释

- `to-lport`：进入逻辑端口（入方向）；`from-lport`：从逻辑端口出发（出方向）。
- `priority`：数字越大越先匹配（与 NACL 编号方向相反，生成器做了 3000 − ruleNo 的转换）。

## 预期执行结果

Packet Journey 中正向与返回路径都显示绿色，返回路径中 `acl-aws-db egress` 匹配新加的规则。

## 自动化验证

验证要求：应用到数据库连通；Internet 无法访问数据库；NACL 中没有 `0.0.0.0/0 allow all` 的偷懒规则。

## 常见错误

- 只在入方向放行：返回流量被丢弃。
- 在 100 号规则之前加了更宽的 deny。
- 把 NACL 当安全组使用，规则数量爆炸。

## 故障排查

```bash
kubectl ko exec nbctl -- acl-list <logical-switch>
kubectl ko trace pod/<pod> -n <ns> --target <dst> --protocol tcp --dst-port 5432
```

## 课后练习

1. 添加规则 90：拒绝 10.10.2.99/32，解释为什么它比 100 号 allow 先生效。
2. 计算当客户端源端口为 51000 时，出方向需要匹配哪条规则。

## 实验清理

浏览器实验：在 Lab 页面点击 **重新开始** 恢复初始拓扑，或点击顶部横幅的 **退出实验** 回到控制台工作区。实验工作区与控制台拓扑相互独立，本课不创建任何真实资源，无需清理集群。
