---
id: 1
slug: platform-overview
stage: 1
title: 平台总览与实验环境
titleEn: Platform overview and lab environment
titleJa: プラットフォーム概要と実験環境
minutes: 40
osi: [1, 3, 7]
objectives:
  - 理解 CloudLab-KubeOVN 的三种运行模式（浏览器模拟 / 本地真实集群 / 混合）
  - 区分 SIMULATION 与 LIVE LAB 标识的含义
  - 在 Windows 11 上通过 Hyper-V 虚拟机准备专用实验集群
prerequisites:
  - 基本的命令行操作
glossary:
  - { zh: 模拟模式, en: Simulation mode, ja: シミュレーションモード, desc: 在浏览器中用 TypeScript 引擎模拟网络行为，不创建任何真实资源 }
  - { zh: 实验集群, en: Lab cluster, ja: 実験クラスタ, desc: 仅供 CloudLab 使用的专用 Kubernetes 集群，绝不能是生产集群 }
  - { zh: 虚拟机, en: Virtual machine, ja: 仮想マシン, desc: 由 Hyper-V 创建并运行 Ubuntu 的隔离环境 }
quiz:
  - q: 浏览器中带 SIMULATION 标识的资源意味着什么？
    options: [已在真实云上创建, 由浏览器内的模拟引擎计算，没有创建真实资源, 运行在本地 Kubernetes 中, 由 AI 生成]
    answer: 1
    explain: SIMULATION 资源只存在于浏览器的 IndexedDB 中，由模拟引擎计算结果。
  - q: CloudLab 的 LIVE LAB 可以连接哪种集群？
    options: [任意 kubeconfig 指向的集群, 公司生产集群, 仅专用的 CloudLab 实验集群, 公有云托管集群]
    answer: 2
    explain: 安全规则要求只操作专用实验集群，kube context 需以 cloudlab 开头。
  - q: Windows 用户运行真实实验的推荐方式是？
    options: [直接在 Windows 上安装 kubelet, 在 Hyper-V 中运行专用 Ubuntu 虚拟机, 修改现有 Docker Desktop 的 Kubernetes, 使用公有云账号]
    answer: 1
    explain: 安装脚本创建专用 Hyper-V 虚拟机，不修改已有 Docker / WSL / Kubernetes 环境。
references:
  - { title: Kube-OVN 文档, url: "https://kubeovn.github.io/docs/stable/en/" }
  - { title: Hyper-V on Windows, url: "https://learn.microsoft.com/virtualization/hyper-v-on-windows/" }
  - { title: Ubuntu Cloud Images, url: "https://cloud-images.ubuntu.com/" }
diagram: multi-cloud
---

## 技术原理

CloudLab-KubeOVN 用开源组件在本地复现公有云的核心网络概念：

| 云概念 | 本地实现 |
| --- | --- |
| VPC / VCN / VNet | Kube-OVN `Vpc`（一个 OVN 逻辑路由器） |
| Subnet | Kube-OVN `Subnet`（一个 OVN 逻辑交换机） |
| Security Group | Kube-OVN `SecurityGroup`（OVN ACL / Port Group） |
| 专线 / 中转网关 | FRRouting BGP + 教学抽象（Virtual WAN） |
| 虚拟机 | Pod，或可选的 KubeVirt VM |

平台有三种运行模式：

- **模式 A：浏览器模拟**（GitHub Pages）。网络模拟引擎在浏览器中计算路由、安全组、NACL、NAT 和数据包路径，所有资源标记 `SIMULATION`。
- **模式 B：本地真实实验**（LIVE LAB）。本地后端连接专用 Kube-OVN 集群，创建真实资源，标记 `LIVE LAB`。后端计划于 Phase 2 实现。
- **模式 C：混合**。在浏览器中设计，生成 Plan / Diff，确认后再应用到真实集群。

## 实际使用场景

- 没有云账号或不想产生费用时，学习 VPC、路由与安全组设计。
- 面试或认证考试前，用数据包路径动画复习网络概念。
- 团队内部培训：每位学员在自己的虚拟机里拥有一个隔离的实验集群。

## 环境准备

浏览器模式只需要现代浏览器。真实实验需要：

- Windows 11 Pro / Enterprise / Education（Hyper-V 可用），CPU 支持虚拟化
- Standard 配置：16 GB 内存分配给虚拟机、6 vCPU、150 GB 动态 VHDX
- 管理员权限（仅用于启用 Hyper-V 和创建虚拟机，脚本会逐项询问）

## 操作命令

```powershell
# 检查环境（不做任何修改）
.\Check-Environment.ps1

# 一键安装（默认 Standard 配置，每个需要管理员权限的步骤都会先询问）
.\Install-CloudLab.ps1 -Profile Standard
```

浏览器模式本地运行：

```bash
npm ci
npm run dev
```

## 配置文件

安装脚本把状态写入 `%LOCALAPPDATA%\CloudLab\state.json`，用于中断后继续：

```json
{
  "profile": "Standard",
  "vmName": "CloudLab-KubeOVN",
  "completedSteps": ["check", "image", "seed", "vm"]
}
```

## 命令解释

- `Check-Environment.ps1`：只读检查 Windows 版本、虚拟化、内存、磁盘、Hyper-V 状态。
- `Install-CloudLab.ps1 -Profile Standard`：按步骤执行，每一步完成后写入状态文件；再次运行会跳过已完成的步骤。
- `npm run dev`：启动 Vite 开发服务器，仅监听 localhost。

## 预期执行结果

```text
[OK] Windows 11 Pro 26100
[OK] CPU virtualization enabled
[OK] RAM 32 GB (Standard needs 16 GB for the VM + host headroom)
[OK] Free disk 412 GB on C:
[WARN] Hyper-V is not enabled — Install-CloudLab.ps1 will ask before enabling it
```

浏览器打开后，顶部栏显示 `SIMULATION` 徽标。

## 自动化验证

```bash
./cloudlab doctor        # 在虚拟机内检查 kubectl、Kube-OVN 组件与 context
./cloudlab status
```

浏览器模式下，打开 **Overview** 页面：资源统计来自当前拓扑，实时指标显示为 N/A（不伪造数据）。

## 常见错误

- BIOS 中未开启 VT-x / AMD-V，导致 Hyper-V 无法启用。
- Windows Home 版没有 Hyper-V：需要升级到 Pro，或仅使用浏览器模式。
- 把 kubeconfig 指向公司集群：CloudLab 会拒绝非 `cloudlab*` context。

## 故障排查

| 现象 | 检查 |
| --- | --- |
| Hyper-V 无法启用 | `systeminfo` 查看 "Hyper-V Requirements" |
| 虚拟机无网络 | `Get-VMNetworkAdapter -VMName CloudLab-KubeOVN` |
| 浏览器页面空白 | 打开开发者工具查看控制台错误 |

## 课后练习

1. 在 Overview 页面中找出拓扑共有多少个 VPC 与子网。
2. 解释为什么监控指标显示为 N/A 而不是一个示例数字。
3. 运行 `Check-Environment.ps1`，记录你的机器适合哪种 Profile。

## 实验清理

浏览器模式：在 **Settings** 中可导出并清除学习记录。真实环境：

```powershell
.\Stop-CloudLab.ps1      # 停止虚拟机
.\Uninstall-CloudLab.ps1 # 仅删除 CloudLab 创建的资源，删除前会确认
```
