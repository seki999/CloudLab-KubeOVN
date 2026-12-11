---
id: 13
slug: terraform-basics
stage: 3
title: Terraform 基础：用 IaC 管理 Kube-OVN 网络
titleEn: Terraform basics with Kube-OVN
titleJa: Terraform 基礎と Kube-OVN
minutes: 70
osi: [3, 7]
objectives:
  - 理解 init / plan / apply / destroy 工作流
  - 用 hashicorp/kubernetes provider 管理 Kube-OVN CRD
  - 养成"先看 Plan 再 Apply"的习惯
prerequisites:
  - Lesson 6
glossary:
  - { zh: 基础设施即代码, en: Infrastructure as Code, ja: Infrastructure as Code, desc: 用声明式代码描述并管理基础设施 }
  - { zh: 执行计划, en: Plan, ja: プラン, desc: Terraform 计算出的变更列表，Apply 前必须审阅 }
  - { zh: 提供者, en: Provider, ja: プロバイダー, desc: Terraform 与某个 API 交互的插件 }
quiz:
  - q: 为什么要先 terraform plan -out=tfplan 再 apply tfplan？
    options: [更快, 保证执行的正是审阅过的变更, 不需要 state, 可以跳过验证]
    answer: 1
    explain: apply 已保存的 plan 文件只执行审阅过的变更；若状态已变化则报错要求重新 plan。
  - q: 常规部署是否推荐每次使用 -target？
    options: [推荐, 不推荐，-target 只用于异常恢复]
    answer: 1
    explain: Terraform 官方说明 -target 用于特殊情况，常规使用会导致配置与状态不一致。
  - q: CloudLab local-lab 模块如何防止误操作生产集群？
    options: [没有防护, 校验 kube context 名称必须以 cloudlab 开头, 需要输入密码, 只读模式]
    answer: 1
    explain: 变量 validation 拒绝不以 cloudlab 开头的 context。
references:
  - { title: Terraform CLI, url: "https://developer.hashicorp.com/terraform/cli" }
  - { title: kubernetes_manifest, url: "https://registry.terraform.io/providers/hashicorp/kubernetes/latest/docs/resources/manifest" }
  - { title: Resource targeting, url: "https://developer.hashicorp.com/terraform/cli/commands/plan#resource-targeting" }
liveLab: true
---

## 技术原理

Terraform 把期望状态（`.tf`）与当前状态（state）比较，生成 Plan，再调用 Provider 执行。CloudLab 的 `infrastructure/terraform/local-lab` 使用 `kubernetes_manifest` 资源，对 Terraform Studio 生成的 Kube-OVN YAML 中的每个文档创建一个资源。

`infrastructure/terraform/reference/{aws,oci,azure,gcp}` 是对照用的参考代码，**从未在真实云账号上 apply**，CI 只执行 `terraform fmt -check` 与 `terraform validate`。

## 实际使用场景

- 团队通过 Pull Request 审阅网络变更。
- 同一份代码在多个环境中重复创建相同结构。

## 环境准备

CloudLab 虚拟机已安装固定版本的 Terraform；kube context 为 `cloudlab`。

## 操作命令

```bash
cd infrastructure/terraform/local-lab
terraform init
terraform fmt -check
terraform validate
terraform plan -out=tfplan
terraform show tfplan | less     # 审阅
terraform apply tfplan           # 确认后执行
kubectl get vpc,subnet -l cloudlab.io/managed=true
```

## 配置文件

`main.tf`（节选，由生成器输出）：

```hcl
variable "kube_context" {
  type    = string
  default = "cloudlab"
  validation {
    condition     = can(regex("^cloudlab", var.kube_context))
    error_message = "Only the dedicated CloudLab lab cluster may be targeted."
  }
}

resource "kubernetes_manifest" "cloudlab" {
  for_each = local.manifests
  manifest = each.value
}
```

## 命令解释

- `init`：下载 provider 并初始化 backend。
- `plan -out`：保存计划；`show` 以可读方式展示。
- `apply tfplan`：只执行该计划，不再交互确认（因为确认发生在审阅 plan 时）。

## 预期执行结果

```text
Plan: 18 to add, 0 to change, 0 to destroy.
...
Apply complete! Resources: 18 added, 0 changed, 0 destroyed.
```

## 自动化验证

```bash
terraform plan -detailed-exitcode   # 0 = 无漂移
```

## 常见错误

- CRD 尚未安装时 `kubernetes_manifest` 在 plan 阶段失败：先确认 Kube-OVN 就绪。
- 用 kubectl 手动修改资源导致漂移。
- 把 `terraform.tfstate` 提交到 Git（已在 .gitignore 中排除）。

## 故障排查

```bash
TF_LOG=DEBUG terraform plan 2> tf.log
terraform state list
terraform state show 'kubernetes_manifest.cloudlab["kubeovn.io/v1/Vpc/cl-aws-tokyo"]'
```

## 课后练习

1. 在 Terraform Studio 中修改拓扑，重新生成 YAML，运行 plan 观察差异。
2. 用 kubectl 修改一个 Subnet 的 Label，再运行 plan 观察漂移。

## 实验清理

```bash
terraform plan -destroy -out=destroy.tfplan
terraform show destroy.tfplan
terraform apply destroy.tfplan
```
