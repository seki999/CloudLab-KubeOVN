---
id: 30
slug: capstone-monitoring
stage: 6
title: 综合项目：跨云设备监控系统
titleEn: "Capstone: cross-cloud device monitoring"
titleJa: 総合プロジェクト：クラウド間デバイス監視
minutes: 120
osi: [3, 4, 7]
objectives:
  - 设计设备 → AWS 采集 → 专线 → OCI 监控的完整数据流
  - 为 SNMP、Syslog、HTTP 上报设计安全规则
  - 规划 Phase 5 中 Python 设备模拟器的接口
prerequisites:
  - Lesson 27
  - Lesson 29
glossary:
  - { zh: 设备模拟器, en: Device simulator, ja: デバイスシミュレーター, desc: 生成设备指标、Trap 与日志的程序（Phase 5） }
  - { zh: 数据管道, en: Data pipeline, ja: データパイプライン, desc: 数据从产生到存储与展示的处理链路 }
quiz:
  - q: 设备发送 SNMP Trap 到 OCI 监控服务器，OCI 安全规则需要放行？
    options: [TCP 162, UDP 162 入方向, UDP 161 出方向, TCP 443]
    answer: 1
    explain: Trap 是设备到服务器的 UDP 162 单向流量。
  - q: 项目中的监控数据在第一版浏览器中如何展示？
    options: [伪造曲线, 只展示数据流路径的模拟结果，指标为 N/A 直到真实模拟器运行, 截图, 随机数]
    answer: 1
    explain: 禁止用静态假数据冒充运行状态；设备模拟器在 Phase 5 实现。
  - q: 设备 HTTP 上报经过 API Gateway 时，限流超过阈值应返回？
    options: ["200", "429", "500", "302"]
    answer: 1
    explain: 429 Too Many Requests。
references:
  - { title: Prometheus SNMP exporter, url: "https://github.com/prometheus/snmp_exporter" }
  - { title: pysnmp, url: "https://docs.lextudio.com/pysnmp/" }
diagram: multi-cloud
---

## 技术原理

```text
设备 (模拟)  ──HTTPS──> AWS API Gateway (i-aws-web) ──> 采集服务 (i-aws-app :8080)
     │                                                  │
     ├──SNMP Trap UDP 162──┐                            │ 专线 dx-tokyo / dx-osaka
     └──Syslog UDP 514─────┴──────────────> OCI 监控服务器 (i-oci-mon: 162, 514, 9090)
```

浏览器版本可以完整模拟这些流量的**网络路径**（Packet Journey 支持 `snmp-trap`、`syslog`、`https` 协议）。真正生成指标与日志的 Python 设备模拟器、采集服务与仪表盘属于 **Phase 5**，当前尚未实现；在它实现之前，仪表盘中的监控指标显示为 N/A。

## 实际使用场景

- 工厂设备、网络设备、IoT 网关的集中监控。
- 监控系统部署在另一朵云，实现与业务系统的故障域隔离。

## 环境准备

浏览器：multi-cloud 预设。Phase 5 实现后：`./cloudlab lab start 30` 部署设备模拟器与采集栈。

## 操作命令

1. Packet Journey：`i-aws-app` → `10.20.4.10`（i-oci-mon）`snmp-trap`，确认单向送达。
2. Packet Journey：`i-aws-app` → `10.20.4.10` `syslog`。
3. Packet Journey：Internet `192.0.2.50` → `203.0.113.10` HTTPS（设备上报入口）。
4. 修改 OCI 监控子网安全规则，只允许来自 10.10.0.0/16 的 162/514，重新验证。
5. 将 dx-tokyo 设置为 DOWN，确认监控流量切换到 dx-osaka。

## 配置文件

设备模拟器的计划配置格式（Phase 5，接口草案）：

```yaml
devices:
  - id: plc-001
    type: plc
    metrics: { interval: 10s, fields: [temperature, vibration] }
    snmp: { trap_target: 10.20.4.10, community_secret: cl-snmp }
    syslog: { target: 10.20.4.10, facility: local0 }
    http: { endpoint: https://203.0.113.10/v1/metrics, api_key_secret: cl-device-key }
```

团体名与 API Key 存放在 Kubernetes Secret 中，不写入配置文件或源码。

## 命令解释

- `trap_target`：Trap 发送目标（监控服务器）。
- `*_secret`：引用 Secret 名称而非明文值。

## 预期执行结果

浏览器中所有监控数据流路径成功；从 Internet 访问 OCI 监控服务器被阻断。

## 自动化验证

在 Troubleshooting Center 中完成 `sg-deny` 与 `gateway-failure` 场景；Packet Journey 结果可导出为报告。

## 常见错误

- 只放行 TCP 162：Trap 使用 UDP。
- 期待 Trap 有响应：它是单向的。
- 把 SNMP community 写进 Git。

## 故障排查

```bash
# Phase 5 后在真实集群中：
kubectl -n cl-monitor logs deploy/cl-trap-receiver --tail=50
tcpdump -ni any udp port 162 or udp port 514
```

## 课后练习

1. 画出完整数据流并标注每一跳的 OSI 层。
2. 设计告警规则：设备 5 分钟无数据上报。
3. 评估把监控服务器放在 GCP 的影响（VPN MTU、延迟）。

## 实验清理

打开 **Overview**，点击 **重置为预设拓扑**，恢复 multi-cloud 预设（修改前建议在 Topology 页面保存快照或导出 JSON）。本课只修改浏览器中的模拟拓扑，不涉及真实资源。
