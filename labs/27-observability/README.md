---
id: 27
slug: observability
stage: 5
title: 可观测性：指标、日志、SNMP 与 Syslog
titleEn: Observability with metrics, logs, SNMP and syslog
titleJa: 可観測性：メトリクス・ログ・SNMP・Syslog
minutes: 70
osi: [4, 7]
objectives:
  - 理解指标、日志、链路追踪三大支柱
  - 使用 Prometheus 采集 Kube-OVN 指标
  - 理解 SNMP Get/Trap 与 Syslog 在网络设备监控中的作用
prerequisites:
  - Lesson 22
glossary:
  - { zh: 简单网络管理协议, en: SNMP, ja: SNMP, desc: 网络设备监控协议，Get 使用 UDP 161，Trap 使用 UDP 162 }
  - { zh: 系统日志, en: Syslog, ja: Syslog, desc: 设备与系统日志的传输协议，常用 UDP 514 }
  - { zh: 指标, en: Metrics, ja: メトリクス, desc: 随时间变化的数值，例如 CPU 使用率、接口流量 }
quiz:
  - q: SNMP Trap 的方向是？
    options: [监控服务器主动轮询设备, 设备主动发送给监控服务器, 双向握手, 只在本地]
    answer: 1
    explain: Trap 是设备发起的单向通知（UDP 162），没有回复。
  - q: Prometheus 默认的采集方式是？
    options: [Push, Pull（定期抓取 /metrics）, SNMP Trap, Syslog]
    answer: 1
    explain: Prometheus 主动拉取目标的 HTTP 指标端点。
  - q: CloudLab 仪表盘在没有连接真实后端时如何显示监控指标？
    options: [显示示例数字, 显示 N/A 并说明原因, 随机生成, 隐藏页面]
    answer: 1
    explain: 平台禁止用静态假数据冒充真实运行状态。
references:
  - { title: Prometheus, url: "https://prometheus.io/docs/introduction/overview/" }
  - { title: Kube-OVN Metrics, url: "https://kubeovn.github.io/docs/stable/en/reference/metrics/" }
  - { title: RFC 3416 SNMPv2 PDU, url: "https://www.rfc-editor.org/rfc/rfc3416" }
  - { title: RFC 5424 Syslog, url: "https://www.rfc-editor.org/rfc/rfc5424" }
---

## 技术原理

- **指标**：Prometheus 拉取 `/metrics`；Kube-OVN 的 controller、cni、pinger 都暴露指标（例如 `pinger` 测量节点与 Pod 间延迟）。
- **日志**：容器 stdout → 节点日志 → Loki / Fluent Bit（可选）。
- **网络设备**：SNMP Get（UDP 161，请求/响应）、SNMP Trap（UDP 162，单向）、Syslog（UDP 514，单向）。

模拟器把 `snmp-trap` 和 `syslog` 视为单向协议：Packet Journey 不会为它们模拟回复路径。

许可证说明：Prometheus 为 Apache-2.0；Grafana 为 AGPL-3.0（仅作为独立部署的可选组件使用）。

## 实际使用场景

- 发现 Kube-OVN 节点间延迟异常。
- 设备监控项目（Lesson 30）：设备发送 Trap 与 Syslog 到 OCI 侧的监控服务器 `i-oci-mon`。

## 环境准备

`./cloudlab lab start 27` 按需安装固定版本的 kube-prometheus-stack（受资源限制，Standard Profile 以上）。

## 操作命令

```bash
kubectl -n kube-system get svc -l app=kube-ovn-pinger
kubectl -n monitoring port-forward svc/prometheus-operated 9090 --address 127.0.0.1
# 浏览器访问 http://127.0.0.1:9090，查询：
#   kube_ovn_pinger_apiserver_latency_ms
#   rate(kube_ovn_subnet_available_ip_count[5m])
```

## 配置文件

ServiceMonitor 示例：

```yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata:
  name: kube-ovn-pinger
  namespace: monitoring
  labels: { cloudlab.io/managed: "true", cloudlab.io/lab: lesson27 }
spec:
  namespaceSelector: { matchNames: [kube-system] }
  selector: { matchLabels: { app: kube-ovn-pinger } }
  endpoints: [{ port: metrics, interval: 30s }]
```

## 命令解释

- `port-forward --address 127.0.0.1`：只在本机回环地址开放，不对外暴露。
- `ServiceMonitor`：告诉 Prometheus Operator 抓取哪些 Service。

## 预期执行结果

Prometheus Targets 页面中 `kube-ovn-pinger` 状态为 UP，查询返回真实数据。

## 自动化验证

```bash
curl -s 'http://127.0.0.1:9090/api/v1/query?query=up{job=~".*pinger.*"}' | jq '.data.result | length'
```

## 常见错误

- ServiceMonitor 标签不匹配 Prometheus 的 selector。
- 在模拟器中期待 SNMP Trap 有回复路径。
- 指标名称随版本变化：以所安装 Kube-OVN 版本的文档为准。

## 故障排查

```bash
kubectl -n monitoring logs -l app.kubernetes.io/name=prometheus --tail=30
kubectl -n kube-system port-forward svc/kube-ovn-pinger 8080 --address 127.0.0.1
curl -s 127.0.0.1:8080/metrics | head
```

## 课后练习

1. 在 Packet Journey 中从 `i-aws-web` 发送 `snmp-trap` 到 `i-oci-mon`，观察单向路径。
2. 写一条 PromQL：子网可用 IP 少于 10 时告警。

## 实验清理

```bash
./cloudlab cleanup --lab 27
```
