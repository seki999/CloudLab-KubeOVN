---
id: 16
slug: vpc-peering
stage: 3
title: VPC Peering 与非传递性
titleEn: VPC peering and non-transitivity
titleJa: VPC ピアリングと非推移性
minutes: 60
osi: [3]
objectives:
  - 建立两个 VPC 之间的对等连接并配置双向路由
  - 理解对等连接为什么不可传递
  - 使用 Kube-OVN vpcPeerings 实现 VPC 互联
prerequisites:
  - Lesson 9
glossary:
  - { zh: 对等连接, en: VPC peering, ja: VPC ピアリング, desc: 两个 VPC 之间的点对点私网连接 }
  - { zh: 非传递性, en: Non-transitive, ja: 非推移的, desc: A↔B、B↔C 不意味着 A↔C }
quiz:
  - q: A 与 B 对等、B 与 C 对等，A 能通过 B 访问 C 吗？
    options: [能, 不能]
    answer: 1
    explain: Peering 不转发来自其他对等连接的流量，需要 A↔C 直连或使用中转网关。
  - q: 建立对等连接后仍无法通信，最常见原因是？
    options: [忘记在两端路由表添加对端 CIDR 路由, 带宽不足, DNS, 实例类型]
    answer: 0
    explain: 对等连接本身不修改路由表。
  - q: Kube-OVN 中 VPC 互联需要哪些配置？
    options: [只需一端配置 vpcPeerings, 两端都配置 vpcPeerings 和 staticRoutes, 只需 Service, NetworkPolicy]
    answer: 1
    explain: 两个 Vpc 各自声明 vpcPeerings（互联地址）和指向对端的 staticRoutes。
references:
  - { title: AWS VPC peering, url: "https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html" }
  - { title: Kube-OVN VPC Peering, url: "https://kubeovn.github.io/docs/stable/en/vpc/vpc-peering/" }
browserLab: vpc-peering
diagram: multi-cloud
liveLab: true
---

## 技术原理

VPC Peering 把两个 VPC 的路由域连接起来，但：

- 两端都需要在路由表中添加对端 CIDR → peering 的路由；
- 地址不能重叠；
- **不可传递**：不会转发从另一个 peering、VPN 或 IGW 进来的流量。

Kube-OVN 通过在两个逻辑路由器之间建立互联端口实现：

```yaml
spec:
  vpcPeerings:
    - remoteVpc: cl-oci-osaka
      localConnectIP: 169.254.100.1/30
  staticRoutes:
    - cidr: 10.20.0.0/16
      nextHopIP: 169.254.100.2
      policy: policyDst
```

## 实际使用场景

- 共享服务 VPC（日志、CI）与业务 VPC 互通。
- 少量 VPC 的简单互联；VPC 数量多时改用中转网关（Lesson 17）。

## 环境准备

浏览器：Lab Center → `vpc-peering`、`peering-non-transitive`。真实集群：完成 Lesson 6。

## 操作命令

```bash
kubectl apply -f labs/16-vpc-peering/manifests/peering.yaml
kubectl ko exec nbctl -- lr-route-list cl-aws-tokyo
kubectl -n cl-aws-private exec cl-app -- sh -c "nc -w 3 10.20.2.10 8080 </dev/null && echo reachable"
bash labs/16-vpc-peering/verify.sh
```

## 配置文件

见 `manifests/peering.yaml`：新建 OCI 风格 VPC `cl-oci-osaka`（10.20.0.0/16）及一个子网和 Pod，两端配置 `vpcPeerings` 与 `staticRoutes`。

## 命令解释

- `localConnectIP`：本端互联地址，两端必须在同一个 /30。
- `nextHopIP`：对端的互联地址。

## 预期执行结果

```text
64 bytes from 10.20.2.10: seq=0 ttl=62 time=0.4 ms
```

TTL 减 2，说明经过了两个逻辑路由器。

## 自动化验证

- 浏览器：AWS ↔ OCI 应用双向可达；在非传递实验中，第三个 VPC 需要独立的 peering。
- 真实集群：`verify.sh`。

## 常见错误

- 只在一端添加路由：单向可达、返回失败（`RETURN_PATH`）。
- 两端 localConnectIP 不在同一子网。
- 期待 peering 传递流量（`PEERING_NOT_TRANSITIVE`）。

## 故障排查

```bash
kubectl ko exec nbctl -- lrp-list cl-aws-tokyo
kubectl ko trace pod/cl-app -n cl-aws-private --target 10.20.2.10 --protocol icmp
```

## 课后练习

1. 在模拟器中再建一个 VPC，与 AWS VPC 对等，验证它无法经 AWS 访问 OCI。
2. 解释为什么企业多 VPC 网络通常改用 Transit Gateway。

## 实验清理

```bash
kubectl delete -f labs/16-vpc-peering/manifests/peering.yaml
kubectl apply -f labs/06-vpc-subnet-design/manifests/vpc.yaml   # 恢复 Lesson 6 VPC 原始配置
```
