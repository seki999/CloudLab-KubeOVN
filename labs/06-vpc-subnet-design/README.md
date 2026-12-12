---
id: 6
slug: vpc-subnet-design
stage: 2
title: VPC 与子网设计
titleEn: VPC and subnet design
titleJa: VPC とサブネット設計
minutes: 60
osi: [3]
objectives:
  - 为 AWS 风格 VPC 设计 public / private / database / management 四层子网
  - 理解云厂商在子网中保留的地址
  - 用 Kube-OVN Vpc 和 Subnet 在真实集群中实现同样的结构
prerequisites:
  - Lesson 5
glossary:
  - { zh: 虚拟私有云, en: VPC, ja: VPC, desc: 云中逻辑隔离的私有网络 }
  - { zh: 子网, en: Subnet, ja: サブネット, desc: VPC 地址空间中的一段，绑定可用区与路由表 }
  - { zh: 无类别域间路由, en: CIDR, ja: CIDR, desc: 地址/前缀长度表示法，例如 10.10.0.0/16 }
  - { zh: 保留地址, en: Reserved addresses, ja: 予約アドレス, desc: 云厂商在每个子网中保留、不能分配给实例的地址 }
quiz:
  - q: 一个 AWS /24 子网可分配给实例的地址有多少个？
    options: ["256", "254", "251", "250"]
    answer: 2
    explain: AWS 在每个子网保留前 4 个和最后 1 个地址，256 - 5 = 251。
  - q: 10.10.3.0/24 是否在 10.10.0.0/16 内？
    options: [是, 否]
    answer: 0
    explain: /16 覆盖 10.10.0.0 – 10.10.255.255。
  - q: 在 Kube-OVN 中，子网通过哪个字段归属到某个 VPC？
    options: [spec.vpc, spec.gateway, metadata.namespace, spec.provider]
    answer: 0
    explain: Subnet 的 spec.vpc 指定所属的 Vpc；未指定时属于默认 VPC ovn-cluster。
references:
  - { title: AWS VPC subnet sizing, url: "https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html" }
  - { title: OCI VCN and subnets, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/Overview_of_VCNs_and_Subnets.htm" }
  - { title: Kube-OVN Custom VPC, url: "https://kubeovn.github.io/docs/stable/en/vpc/vpc/" }
browserLab: vpc-subnet-design
diagram: aws-single
liveLab: true
---

## 技术原理

VPC 定义一个私有地址空间（CloudLab 中 AWS 为 `10.10.0.0/16`），子网把它切分成更小的块：

| 子网 | CIDR | 用途 |
| --- | --- | --- |
| public | 10.10.1.0/24 | 面向 Internet 的 Web / 负载均衡 |
| private | 10.10.2.0/24 | 应用层 |
| database | 10.10.3.0/24 | 数据库，不允许直接访问 Internet |
| management | 10.10.4.0/24 | 堡垒机、监控 |

子网必须完全落在 VPC CIDR 内，并且互不重叠。各云厂商在子网中保留地址：AWS 与 Azure 5 个，GCP 4 个，OCI 3 个。

在 Kube-OVN 中，`Vpc` 是逻辑路由器，`Subnet` 是连接到它的逻辑交换机；不同 Vpc 的地址可以重叠，彼此默认隔离。

## 实际使用场景

- 三层 Web 架构：把数据库放在没有 Internet 路由的子网。
- 为后续扩展预留地址：/16 中只用 4 个 /24，留出大量空间。

## 环境准备

- 浏览器：Lab Center → `vpc-subnet-design`。
- 真实集群：Kube-OVN 已安装，context 为 `cloudlab`。

## 操作命令

浏览器实验：在 **Subnets** 页面中为 VPC 创建四个子网并修正冲突。

真实集群：

```bash
kubectl apply -f labs/06-vpc-subnet-design/manifests/vpc.yaml
kubectl get vpc cl-aws-tokyo
kubectl get subnet -l cloudlab.io/lab=lesson06
kubectl -n cl-aws-private get pod cl-app -o wide
```

## 配置文件

`manifests/vpc.yaml`（节选）：

```yaml
apiVersion: kubeovn.io/v1
kind: Vpc
metadata:
  name: cl-aws-tokyo
  labels: { cloudlab.io/managed: "true", cloudlab.io/lab: lesson06 }
spec:
  namespaces: [cl-aws-public, cl-aws-private]
---
apiVersion: kubeovn.io/v1
kind: Subnet
metadata:
  name: cl-aws-private
spec:
  vpc: cl-aws-tokyo
  cidrBlock: 10.10.2.0/24
  gateway: 10.10.2.1
  protocol: IPv4
  namespaces: [cl-aws-private]
```

## 命令解释

- `spec.namespaces`（Vpc）：允许使用该 VPC 的 Namespace。
- `spec.namespaces`（Subnet）：该 Namespace 中的 Pod 默认从此子网分配 IP。
- `spec.gateway`：子网网关地址，对应逻辑路由器端口。

## 预期执行结果

```text
NAME            ENABLEEXTERNAL   SUBNETS
cl-aws-tokyo    false            ["cl-aws-public","cl-aws-private"]

NAME    READY   IP          NODE
cl-app  1/1     10.10.2.2   cloudlab-node
```

## 自动化验证

- 浏览器：点击 **自动验证**，检查子网数量、CIDR 归属、无重叠、无校验错误。
- 真实集群：`bash labs/06-vpc-subnet-design/verify.sh`。

## 常见错误

- `SUBNET_OUTSIDE_VPC`：子网 CIDR 不在 VPC 范围内。
- `SUBNET_OVERLAP`：两个子网重叠。
- 在 Kube-OVN 中，自定义 VPC 的子网 CIDR 与默认 `ovn-default` 冲突不会报错（不同 VPC 允许重叠），但会在 VPC 互联时出问题。

## 故障排查

```bash
kubectl describe subnet cl-aws-private   # 查看 Status 与 Conditions
kubectl -n kube-system logs deploy/kube-ovn-controller | grep cl-aws
kubectl ko exec nbctl -- lr-route-list cl-aws-tokyo
```

## 课后练习

1. 计算 10.10.1.0/26 在 AWS 中可用的地址数。
2. 在 Topology 页面为 OCI VCN 增加一个 10.20.5.0/24 子网。
3. 为什么数据库子网不应该关联带有 0.0.0.0/0 → IGW 的路由表？

## 实验清理

```bash
kubectl delete -f labs/06-vpc-subnet-design/manifests/vpc.yaml
```

浏览器：Lab 页面点击 **重新开始** 或退出实验。
