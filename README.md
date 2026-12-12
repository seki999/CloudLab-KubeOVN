# CloudLab-KubeOVN — 多云基础设施学习平台

[English](README.en.md) · [日本語](README.ja.md)

以 **Kube-OVN** 为核心，用开源组件在本地学习 AWS / OCI / Azure / GCP 的云网络与云原生基础设施。**不需要云账号，不产生费用。**

> ⚠️ 本项目与 Amazon Web Services、Oracle、Microsoft、Google 无关联。云厂商名称仅用于说明概念对应关系；本地实现均为**教学等价物**，不兼容云厂商 API。

## 三种运行模式

| 模式 | 说明 | 状态 |
| --- | --- | --- |
| A. 浏览器模拟 | GitHub Pages / 本地 `npm run dev`。网络模拟引擎在浏览器中计算路由、安全组、NACL、NAT 与数据包路径，界面标记 **SIMULATION** | ✅ Phase 1 已实现 |
| B. 本地真实实验 | Windows 一键安装 Hyper-V 虚拟机 + kubeadm + Kube-OVN；LIVE LAB 控制台（Go 后端）实时显示集群状态，课程清单与 `cloudlab` CLI 操作真实资源，标记 **LIVE LAB** | ✅ 已在一台 Windows 11 真机上安装并验证（9 节 LIVE 课程通过）；其他机型未测试 |
| C. 混合 | 浏览器设计 / 课程清单 → Plan（服务端 dry-run + 逐字段 Diff）→ 输入确认码 → Apply → 就绪检查 → Rollback / Destroy | ✅ 已在真实集群上验证（直接调用 Kubernetes API，不运行 `terraform` 命令） |

当前完成情况以 [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) 为准。

## 功能（Phase 1）

- 云管理控制台：VPC / Subnet / Route Table / Security Group / NACL / Gateway / Instance 的增删改，配置校验
- 2D 网络拓扑（Vue Flow）：拖拽创建、连线配置路由、过滤、快照、JSON/YAML 导入导出
- Packet Journey：逐跳动画、匹配规则、NAT 前后地址、OSI 层、返回路径
- 30 节完整课程（每节 12 个必备章节 + 测验 + 词汇 + 参考资料），11 个可自动验证的浏览器实验
- 30 个故障排查场景（16 个模拟注入 + 14 个根因诊断，示例输出明确标注为 SAMPLE）
- Terraform Studio：根据拓扑生成 Kube-OVN YAML、本地 Terraform 与四大云参考代码
- Cloud Service Mapping、OSI 七层视图、考试中心、词汇表、学习记录（IndexedDB，可导出/导入）
- 中文 / English / 日本語

## 快速开始（浏览器模式）

```bash
npm ci
npm run dev        # http://localhost:5173
```

## Windows 一键安装（真实实验环境）

要求：Windows 11 Pro/Enterprise/Education、CPU 虚拟化、Standard 配置建议 32 GB 内存。

```powershell
.\Check-Environment.ps1                 # 只读检查
.\Install-CloudLab.ps1                  # 默认 Standard：16 GB / 6 vCPU / 150 GB 动态磁盘
.\Install-CloudLab.ps1 -Profile Lite    # 8 GB / 4 vCPU / 80 GB
.\Start-CloudLab.bat                    # 启动并打开控制台（仅 127.0.0.1）
.\Stop-CloudLab.ps1
.\Update-CloudLab.ps1
.\Uninstall-CloudLab.ps1                # 只删除 CloudLab 创建的资源，删除前确认
```

安装过程：环境检查 → （确认后）启用 Hyper-V → 下载并校验 Ubuntu Cloud Image → 创建专用虚拟机（cloud-init）→ 安装固定版本的 containerd / Kubernetes / Kube-OVN → 在集群内构建并部署控制台 → 健康检查 → 创建桌面快捷方式。每一步记录在 `%LOCALAPPDATA%\CloudLab\state.json`，中断后重新运行即可继续。详见 [docs/windows-install.md](docs/windows-install.md)。

## 虚拟机内 CLI

```bash
cloudlab doctor
cloudlab status
cloudlab lab list
cloudlab lab start 6 && cloudlab lab verify 6
cloudlab cleanup --lab 6
```

## 开发

```bash
npm run typecheck && npm run lint && npm test && npm run build && npm run e2e
npm run gen:examples   # 重新生成 infrastructure/ 中的示例 YAML 与 Terraform
```

目录结构与设计见 [ARCHITECTURE.md](ARCHITECTURE.md)，路线图见 [ROADMAP.md](ROADMAP.md)，安全说明见 [SECURITY.md](SECURITY.md)。

## 许可证

[Apache-2.0](LICENSE)。第三方组件许可证见 [docs/third-party-licenses.md](docs/third-party-licenses.md)。
