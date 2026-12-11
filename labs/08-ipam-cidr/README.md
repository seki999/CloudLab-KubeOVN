---
id: 8
slug: ipam-cidr
stage: 2
title: IPAM 与 CIDR 规划
titleEn: IPAM and CIDR planning
titleJa: IPAM と CIDR 設計
minutes: 50
osi: [3]
objectives:
  - 计算网络地址、广播地址、可用主机数
  - 发现并修复多云 CIDR 冲突
  - 理解 Kube-OVN 的固定 IP 与 IP 池
prerequisites:
  - Lesson 6
glossary:
  - { zh: IP 地址管理, en: IPAM, ja: IP アドレス管理, desc: 规划、分配并跟踪 IP 地址 }
  - { zh: 地址重叠, en: Overlapping CIDR, ja: CIDR の重複, desc: 两个网络包含相同地址，互联时无法正确路由 }
  - { zh: 前缀长度, en: Prefix length, ja: プレフィックス長, desc: CIDR 中 / 后面的数字，表示网络位数 }
quiz:
  - q: 10.20.0.0/16 与 10.20.128.0/17 的关系是？
    options: [不重叠, 后者包含在前者中, 前者包含在后者中, 相同]
    answer: 1
    explain: /17 是 /16 的一半，完全落在其中。
  - q: 为什么需要互联的 VPC 不能使用重叠的 CIDR？
    options: [价格更高, 路由无法区分目的地址属于哪个网络, 云厂商不允许创建, DNS 会失败]
    answer: 1
    explain: 同一目的地址匹配到两个网络时，路由器只能选择其中一个。
  - q: 在 Kube-OVN 中为 Pod 指定固定 IP 使用哪个注解？
    options: [ovn.kubernetes.io/ip_address, kubernetes.io/ip, cni.projectcalico.org/ipAddrs, kubeovn.io/static]
    answer: 0
    explain: ovn.kubernetes.io/ip_address 指定 Pod 的固定 IP。
references:
  - { title: RFC 4632 CIDR, url: "https://www.rfc-editor.org/rfc/rfc4632" }
  - { title: Kube-OVN Fixed Addresses, url: "https://kubeovn.github.io/docs/stable/en/guide/static-ip-mac/" }
browserLab: ipam-cidr-fix
diagram: multi-cloud
---

## 技术原理

CIDR `a.b.c.d/n` 中前 n 位是网络位：

- /16 → 65,536 个地址；/24 → 256；/28 → 16。
- 网络地址 = IP AND 掩码；广播地址 = 网络地址 OR 反掩码。

多云规划的首要原则：**需要互联的网络地址不能重叠**。CloudLab 的规划：AWS 10.10/16、OCI 10.20/16、Azure 10.30/16、GCP 10.40/16，并避开 Kubernetes 的 POD_CIDR（10.16/16）、SVC_CIDR（10.96/12）和 JOIN_CIDR（100.64/16）。

## 实际使用场景

- 企业合并后两套网络都使用 10.0.0.0/16，无法直接互联，只能 NAT 或重新编址。
- 预先为每个区域、每个云分配地址块，写入 IPAM 表。

## 环境准备

浏览器：Lab Center → `ipam-cidr-fix`。实验中某个 VPC 被错误配置为与另一个已连接 VPC 重叠的地址。

## 操作命令

1. 打开 **Topology**，在校验面板中查看 `CIDR_CONFLICT` 错误。
2. 在 **Virtual Networks** 中修改冲突 VPC 的 CIDR，并相应修改其子网与实例 IP。
3. 点击 **自动验证**。

真实集群中查看 IP 分配：

```bash
kubectl get ip | head
kubectl get subnet -o custom-columns=NAME:.metadata.name,CIDR:.spec.cidrBlock,USED:.status.v4usingIPs,AVAIL:.status.v4availableIPs
```

## 配置文件

固定 IP 的 Pod：

```yaml
metadata:
  annotations:
    ovn.kubernetes.io/ip_address: 10.10.2.10
```

## 命令解释

- `kubectl get ip`：Kube-OVN 的 IP CRD，每个已分配地址一条记录。
- `v4usingIPs / v4availableIPs`：子网地址使用情况。

## 预期执行结果

校验面板中 `CIDR_CONFLICT` 消失；Packet Journey 从 AWS 应用访问 OCI 应用成功。

## 自动化验证

验证检查：无校验错误、相关 VPC CIDR 不重叠、跨云连通性测试通过。

## 常见错误

- 只改了 VPC CIDR 忘记改子网：`SUBNET_OUTSIDE_VPC`。
- 实例 IP 落在保留地址：`RESERVED_IP`。

## 故障排查

```bash
python3 -c "import ipaddress as i; print(i.ip_network('10.20.0.0/16').overlaps(i.ip_network('10.20.128.0/17')))"
kubectl describe subnet <name> | grep -A3 Conditions
```

## 课后练习

1. 为 Osaka 区域规划一组不与现有网络重叠的 VPC CIDR。
2. 计算 10.40.2.0/23 的第一个与最后一个可用地址（GCP 规则）。

## 实验清理

浏览器实验：在 Lab 页面点击 **重新开始** 恢复初始拓扑，或点击顶部横幅的 **退出实验** 回到控制台工作区。实验工作区与控制台拓扑相互独立，本课不创建任何真实资源，无需清理集群。
