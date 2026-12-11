---
id: 29
slug: multicloud-design
stage: 6
title: 多云网络综合设计
titleEn: Multi-cloud network design
titleJa: マルチクラウドネットワーク設計
minutes: 90
osi: [3, 4, 7]
objectives:
  - 综合运用 CIDR、路由、安全、专线与 VPN 设计四云互联网络
  - 用 Topology、Packet Journey 和 Terraform Studio 完成设计—验证—导出闭环
  - 编写设计说明与验收测试
prerequisites:
  - Lesson 20
  - Lesson 21
glossary:
  - { zh: 中心辐射, en: Hub and spoke, ja: ハブ＆スポーク, desc: 以中转网关为中心连接多个网络的拓扑 }
  - { zh: 验收测试, en: Acceptance test, ja: 受け入れテスト, desc: 证明设计满足需求的一组可重复检查 }
quiz:
  - q: 多云设计中第一个要确定的是？
    options: [实例类型, 不重叠的地址规划, 监控工具, 颜色主题]
    answer: 1
    explain: 地址重叠会使后续所有互联方案失效。
  - q: Azure 与 GCP 通过 VPN 连接到 AWS TGW，Azure 能否访问 OCI？
    options: [一定能, 取决于 TGW 与 DRG 路由表是否包含相应路由与回程, 一定不能, 只能用 DNS]
    answer: 1
    explain: 中转网关可以传递路由，但需要每一跳都有正确的路由和回程。
  - q: 设计的"验收测试"应该？
    options: [只描述成功路径, 同时包含应该成功与应该被阻断的流量, 只测试 ICMP, 由人工目测]
    answer: 1
    explain: 安全设计同样需要验证"不应通"的路径。
references:
  - { title: AWS Hybrid connectivity whitepaper, url: "https://docs.aws.amazon.com/whitepapers/latest/hybrid-connectivity/hybrid-connectivity.html" }
  - { title: OCI Multicloud, url: "https://docs.oracle.com/en-us/iaas/Content/multicloud/overview.htm" }
diagram: multi-cloud
---

## 技术原理

本课是第 6–21 课的综合。参考设计（即 multi-cloud 预设）：

```text
AWS 10.10/16 ─ TGW ─┬─ dx-tokyo (主, 4ms) ─┐
                    ├─ dx-osaka (备, 9ms) ─┴─ DRG ─ OCI 10.20/16
                    ├─ vpn-azure (MTU 1400) ─ Azure 10.30/16
                    └─ vpn-gcp   (MTU 1400) ─ GCP 10.40/16
```

设计原则：地址不重叠；每个 VPC 四层子网；数据库无 Internet 路由；跨云只开放必要端口；专线主备 + VPN 备份；所有资源可导出为 IaC。

## 实际使用场景

- 应用在 AWS，数据库在 OCI，数据分析在 GCP，办公系统在 Azure。
- 并购后整合多个云账号的网络。

## 环境准备

浏览器：Overview → 重置为 multi-cloud 预设，或在 Topology 中从空白开始。

## 操作命令

1. 用 Topology 页面完成或修改设计，确保校验面板没有错误。
2. 为下列验收用例逐一运行 Packet Journey，并记录结果：
   - Internet → AWS Web 80：成功
   - Internet → AWS DB 5432：被阻断
   - AWS App → OCI App 8080：成功，经 dx-tokyo
   - dx-tokyo DOWN 后 AWS App → OCI App：成功，经 dx-osaka
   - Azure App → GCP Function 443：按你的设计决定成功或阻断，并说明理由
3. Terraform Studio 导出 Kube-OVN YAML 与参考 Terraform。
4. Topology → 导出 JSON 作为设计存档；保存快照。

## 配置文件

导出的拓扑 JSON（`cloudlab.topology/v1`）与 `cloudlab-kubeovn.yaml`。

## 命令解释

在真实集群中应用导出的设计：

```bash
cd infrastructure/terraform/local-lab
cp ~/Downloads/cloudlab-kubeovn.yaml .
terraform plan -out=tfplan && terraform show tfplan
terraform apply tfplan
```

Virtual WAN 网关（TGW、DRG、DX、VPN）不会生成 Kube-OVN 资源，生成文件头部会列出它们；真实集群中用 VPC Peering（Lesson 16）或 FRR/WireGuard（Lesson 18/21）实现。

## 预期执行结果

全部验收用例符合预期；校验面板 0 错误；导出文件可被 `terraform validate` 与 `kubectl apply --dry-run=server` 接受。

## 自动化验证

```bash
kubectl apply --dry-run=server -f cloudlab-kubeovn.yaml
```

浏览器：每个验收用例的 Packet Journey 结果可在 OSI 页面查看逐层处理。

## 常见错误

- 只测成功路径，忽略应被阻断的路径。
- VPN MTU 1400，大包访问 Azure 失败。
- 修改设计后忘记重新导出 IaC。

## 故障排查

使用 Packet Journey 的逐跳信息，配合 Troubleshooting Center 中的同类场景。

## 课后练习

1. 写一页设计说明：地址规划表、路由表、安全规则矩阵、故障切换策略。
2. 把设计改为 GCP 作为中心，比较两种方案的延迟与故障域。

## 实验清理

Overview → 重置为预设拓扑；真实集群执行 destroy plan。
