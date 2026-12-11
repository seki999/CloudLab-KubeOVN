---
id: 20
slug: dual-region-ha
stage: 4
title: 双区域高可用与故障切换
titleEn: Dual-region high availability and failover
titleJa: デュアルリージョン HA とフェイルオーバー
minutes: 60
osi: [1, 3]
objectives:
  - 设计东京主、大阪备的双专线方案
  - 理解 BGP 路由撤销驱动的自动故障切换
  - 区分静态路由与动态路由在故障时的行为
prerequisites:
  - Lesson 19
glossary:
  - { zh: 故障切换, en: Failover, ja: フェイルオーバー, desc: 主路径故障时流量自动转移到备用路径 }
  - { zh: 双向转发检测, en: BFD, ja: BFD, desc: 毫秒级链路故障检测，加速 BGP 收敛 }
  - { zh: 恢复时间目标, en: RTO, ja: RTO, desc: 故障后恢复服务所需的最长时间 }
quiz:
  - q: 主专线故障时，指向它的静态路由会？
    options: [自动撤销, 保持存在，流量被丢弃（黑洞）, 自动指向备线, 转为 BGP]
    answer: 1
    explain: 静态路由不感知下一跳状态（除非配合健康检查/BFD）；模拟器中会报 GATEWAY_DOWN。
  - q: 让东京为主、大阪为备，可以？
    options: [大阪路由更具体, 东京 metric/MED 更小或大阪做 AS_PATH prepend, 删除大阪路由, 随机]
    answer: 1
    explain: 相同前缀时通过属性控制优先级，保留备份路由。
  - q: BFD 的作用是？
    options: [加密, 快速检测故障以加速收敛, 地址分配, DNS]
    answer: 1
    explain: BGP Hold Timer 默认 90–180 秒，BFD 可缩短到亚秒级。
references:
  - { title: AWS Direct Connect resiliency, url: "https://docs.aws.amazon.com/directconnect/latest/UserGuide/resiliency_toolkit.html" }
  - { title: OCI FastConnect redundancy, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/fastconnectresiliency.htm" }
  - { title: FRR BFD, url: "https://docs.frrouting.org/en/latest/bfd.html" }
browserLab: dual-region-failover
diagram: multi-cloud
---

## 技术原理

TGW 与 DRG 路由表中同一前缀有两条 BGP 路由：

| 前缀 | 下一跳 | metric |
| --- | --- | --- |
| 10.20.0.0/16 | dx-tokyo | 10 |
| 10.20.0.0/16 | dx-osaka | 20 |

正常时选 metric 小的东京。东京专线 DOWN → BGP 会话断开 → 路由撤销 → 只剩大阪 → 自动切换。如果配置的是**静态**路由，故障后路由仍然存在，流量被送往已失效的下一跳。

## 实际使用场景

- 金融系统要求单条专线故障不影响业务。
- 区域级灾备：东京区域整体故障时切换到大阪。

## 环境准备

浏览器：Lab Center → `dual-region-failover`。

## 操作命令

1. 运行 Packet Journey，确认路径经过 dx-tokyo。
2. Gateways → `dx-tokyo` → **Set DOWN**。
3. 再次运行，路径应自动切换到 dx-osaka；若失败，检查哪一侧缺少备份路由或使用了静态路由。

## 配置文件

FRR 中用 AS_PATH prepend 让大阪成为备线：

```text
route-map OSAKA-OUT permit 10
 set as-path prepend 64512 64512
router bgp 64512
 neighbor 169.254.20.1 route-map OSAKA-OUT out
```

## 命令解释

- `as-path prepend`：人为加长 AS_PATH，使对端优先选择另一条路径。
- 模拟器中的 metric 抽象代表这些属性的综合结果。

## 预期执行结果

```text
before: tgw-aws → dx-tokyo (bgp m10)
after DOWN: dx-tokyo withdrawn; tgw-aws → dx-osaka (bgp m20), latency +5 ms
```

## 自动化验证

验证在 dx-tokyo 为 DOWN 时仍然连通且经过 dx-osaka，并在恢复 UP 后回到东京。

## 常见错误

- 只在 AWS 侧配置备份，OCI 侧回程仍只走东京。
- 使用静态路由：故障后黑洞（故障场景 failover-failed）。

## 故障排查

检查两侧网关路由表的候选路由、BGP 状态（withdrawn 标记）、回程路径。

## 课后练习

1. 计算主备切换前后的单向延迟差。
2. 如果两条线 metric 相同，会发生什么？真实云中的 ECMP 行为是什么？

## 实验清理

浏览器实验：在 Lab 页面点击 **重新开始** 恢复初始拓扑，或点击顶部横幅的 **退出实验** 回到控制台工作区。实验工作区与控制台拓扑相互独立，本课不创建任何真实资源，无需清理集群。
