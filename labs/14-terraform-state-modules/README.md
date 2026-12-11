---
id: 14
slug: terraform-state-modules
stage: 3
title: Terraform 状态、模块与团队协作
titleEn: Terraform state, modules and collaboration
titleJa: Terraform の状態・モジュール・チーム開発
minutes: 70
osi: [7]
objectives:
  - 理解 state、锁与远端 backend
  - 体验多人同时修改时的 stale plan 与 state lock
  - 把重复结构抽象为模块
prerequisites:
  - Lesson 13
glossary:
  - { zh: 状态文件, en: State, ja: ステート, desc: Terraform 记录真实资源与配置映射的文件 }
  - { zh: 状态锁, en: State lock, ja: ステートロック, desc: 防止多人同时修改 state 的锁 }
  - { zh: 模块, en: Module, ja: モジュール, desc: 可复用的 Terraform 配置单元 }
  - { zh: 配置漂移, en: Drift, ja: ドリフト, desc: 真实资源被 Terraform 之外的方式修改 }
quiz:
  - q: 两人同时 apply 同一 state 时，后者通常看到？
    options: [成功, Error acquiring the state lock, 自动合并, 资源被删除]
    answer: 1
    explain: 支持锁的 backend 会阻止并发写入。
  - q: 何时可以使用 terraform force-unlock？
    options: [遇到锁就用, 确认持锁进程已不存在后才用, 每次 apply 前, 从不]
    answer: 1
    explain: 强制解锁可能导致 state 损坏，只在确认锁已失效时使用。
  - q: A 执行 plan 后 B 先 apply 了，A 再 apply 旧 plan 会？
    options: [覆盖 B 的修改, 报 Saved plan is stale，需要重新 plan, 合并两者, 静默跳过]
    answer: 1
    explain: Terraform 检测到 state 已改变，拒绝执行过期的计划。
references:
  - { title: Terraform State, url: "https://developer.hashicorp.com/terraform/language/state" }
  - { title: Backend kubernetes, url: "https://developer.hashicorp.com/terraform/language/backend/kubernetes" }
  - { title: Modules, url: "https://developer.hashicorp.com/terraform/language/modules" }
liveLab: true
---

## 技术原理

- **state** 记录每个资源地址对应的真实对象。
- **backend** 决定 state 存在哪里；`kubernetes` backend 把 state 存在集群的 Secret 中并用 Lease 加锁，适合本地实验（不需要云账号）。
- **模块** 把"一个 VPC + 四个子网"这样的结构封装起来，用变量区分 AWS 风格与 OCI 风格。

## 实际使用场景

- 多名工程师维护同一套网络：必须使用远端 backend 与锁。
- 使用模块统一命名、标签与安全基线。

## 环境准备

完成 Lesson 13。准备两个终端，模拟两名学员 A 和 B，使用同一个目录与 backend。

## 操作命令

```bash
# backend 配置（两个终端相同）
cat > backend.tf <<'TF'
terraform {
  backend "kubernetes" {
    secret_suffix = "cloudlab-team"
    namespace     = "cl-terraform"
    config_context = "cloudlab"
  }
}
TF
kubectl create ns cl-terraform && kubectl label ns cl-terraform cloudlab.io/managed=true
terraform init -migrate-state

# 终端 A
terraform plan -out=a.tfplan
# 终端 B：修改一个子网后
terraform apply -auto-approve   # 仅在本实验中演示并发，常规流程仍是 plan → 审阅 → apply
# 终端 A
terraform apply a.tfplan        # → Saved plan is stale
```

## 配置文件

模块调用示例：

```hcl
module "aws_tokyo" {
  source = "./modules/kubeovn-vpc"
  name   = "cl-aws-tokyo"
  cidr   = "10.10.0.0/16"
  tiers  = ["public", "private", "database", "management"]
}
```

## 命令解释

- `secret_suffix`：state Secret 名称为 `tfstate-default-cloudlab-team`。
- `-migrate-state`：把本地 state 迁移到新 backend。
- `-refresh-only`：只把真实状态同步到 state，用于处理漂移。

## 预期执行结果

```text
Error: Saved plan is stale
The given plan file can no longer be applied because the state was changed by another operation after the plan was created.
```

## 自动化验证

```bash
kubectl -n cl-terraform get secret -l tfstate=true
terraform plan -detailed-exitcode
```

## 常见错误

- 本地 state 与远端 state 同时存在，团队成员看到不同结果。
- 在 CI 中使用 `-lock=false`。
- 用 `-target` 作为日常部署方式，导致依赖资源长期不一致。

## 故障排查

```bash
terraform state list
terraform state pull | jq '.serial, .lineage'
kubectl -n cl-terraform get lease
```

## 课后练习

1. 把 Lesson 13 的配置重构为模块，并为 OCI 风格调用一次。
2. 用 kubectl 修改一个资源，比较 `plan` 与 `plan -refresh-only` 的输出。

## 实验清理

```bash
terraform plan -destroy -out=destroy.tfplan && terraform show destroy.tfplan
terraform apply destroy.tfplan
kubectl delete ns cl-terraform
```
