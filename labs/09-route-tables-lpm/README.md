---
id: 9
slug: route-tables-lpm
stage: 2
title: 路由表与最长前缀匹配
titleEn: Route tables and longest prefix match
titleJa: ルートテーブルと最長一致
minutes: 55
osi: [3]
objectives:
  - 掌握最长前缀匹配（LPM）规则
  - 理解 local、static、blackhole 路由
  - 在 Kube-OVN VPC 中配置静态路由
prerequisites:
  - Lesson 6
glossary:
  - { zh: 最长前缀匹配, en: Longest prefix match, ja: 最長一致, desc: 多条路由匹配时选择前缀最长（最具体）的一条 }
  - { zh: 下一跳, en: Next hop, ja: ネクストホップ, desc: 数据包被转发到的下一个设备或地址 }
  - { zh: 黑洞路由, en: Blackhole route, ja: ブラックホールルート, desc: 匹配后直接丢弃的路由 }
quiz:
  - q: 目的 10.20.2.10，路由有 10.0.0.0/8 和 10.20.0.0/16，选择哪条？
    options: [10.0.0.0/8, 10.20.0.0/16, 两条负载均衡, 都不选]
    answer: 1
    explain: /16 比 /8 更具体。
  - q: 0.0.0.0/0 在什么情况下被选中？
    options: [总是, 没有更具体的匹配时, 只用于 IPv6, 只用于 ICMP]
    answer: 1
    explain: 默认路由前缀长度为 0，是最不具体的匹配。
  - q: Kube-OVN 中静态路由配置在哪里？
    options: [Subnet.spec.routes, Vpc.spec.staticRoutes, Pod 注解, ConfigMap]
    answer: 1
    explain: Kube-OVN 的路由是 VPC 级的，配置在 Vpc.spec.staticRoutes。
references:
  - { title: AWS Route tables, url: "https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html" }
  - { title: Kube-OVN VPC static routes, url: "https://kubeovn.github.io/docs/stable/en/vpc/vpc/" }
browserLab: longest-prefix-match
diagram: multi-cloud
liveLab: true
---

## 技术原理

路由器为每个数据包查找路由表：

1. 找出所有包含目的地址的路由。
2. 选择**前缀最长**的。
3. 前缀相同时，CloudLab 模拟器按 local > static > bgp，再按 metric 选择。

`local` 路由由 VPC CIDR 自动生成，不能删除；`blackhole` 路由用于显式丢弃。

注意差异：AWS / OCI 的路由表是**子网级**的；Kube-OVN 的 `staticRoutes` 属于整个 VPC（一个逻辑路由器），也支持基于源地址的策略路由（`policy: policySrc`）。

## 实际使用场景

- 默认路由去 NAT，但到本地数据中心的 10/8 去中转网关。
- 用更具体的 /24 路由临时把某个网段引到防火墙。

## 环境准备

浏览器：Lab Center → `longest-prefix-match`。真实集群需要先完成 Lesson 6 的 VPC。

## 操作命令

```bash
kubectl apply -f labs/09-route-tables-lpm/manifests/static-routes.yaml
kubectl get vpc cl-aws-tokyo -o jsonpath='{.spec.staticRoutes}' | jq
kubectl ko exec nbctl -- lr-route-list cl-aws-tokyo
```

## 配置文件

```yaml
apiVersion: kubeovn.io/v1
kind: Vpc
metadata:
  name: cl-aws-tokyo
spec:
  staticRoutes:
    - cidr: 10.20.0.0/16
      nextHopIP: 10.10.1.254
      policy: policyDst
    - cidr: 10.20.2.0/24
      nextHopIP: 10.10.1.253
      policy: policyDst
```

## 命令解释

- `policyDst`：按目的地址匹配（常规路由）。
- `lr-route-list`：显示 OVN 逻辑路由器的路由，可确认 CRD 已生效。

## 预期执行结果

```text
IPv4 Routes
Route Table <main>:
            10.20.2.0/24               10.10.1.253 dst-ip
            10.20.0.0/16               10.10.1.254 dst-ip
```

访问 10.20.2.10 使用第一条（/24），访问 10.20.3.10 使用第二条（/16）。

## 自动化验证

- 浏览器：验证检查指定目的地址走预期的下一跳。
- 真实集群：`bash labs/09-route-tables-lpm/verify.sh` 检查两条路由出现在 OVN 中。

## 常见错误

- 下一跳地址不在任何直连子网中：OVN 中路由无效。
- 以为路由表按顺序匹配：实际是按前缀长度。

## 故障排查

```bash
kubectl ko exec nbctl -- lr-route-list cl-aws-tokyo
kubectl ko trace pod/cl-app -n cl-aws-private --target 10.20.2.10 --protocol icmp
```

## 课后练习

1. 在模拟器中添加 `10.20.2.10/32 → blackhole`，观察结果。
2. 解释为什么不能删除 local 路由。

## 实验清理

```bash
kubectl patch vpc cl-aws-tokyo --type=json -p='[{"op":"remove","path":"/spec/staticRoutes"}]'
```
