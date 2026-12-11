---
id: 23
slug: helm-kustomize
stage: 5
title: Helm 与 Kustomize
titleEn: Helm and Kustomize
titleJa: Helm と Kustomize
minutes: 60
osi: [7]
objectives:
  - 使用 Helm 安装、升级、回滚 Chart
  - 使用 Kustomize overlay 区分环境
  - 为所有实验资源统一添加 CloudLab 标签
prerequisites:
  - Lesson 4
glossary:
  - { zh: 图表包, en: Helm chart, ja: Helm チャート, desc: 打包的 Kubernetes 模板与默认值 }
  - { zh: 发布, en: Release, ja: リリース, desc: Chart 在集群中的一次安装实例 }
  - { zh: 覆盖层, en: Overlay, ja: オーバーレイ, desc: Kustomize 中在基础配置上叠加的环境差异 }
quiz:
  - q: Helm 回滚到上一个版本的命令是？
    options: [helm undo, helm rollback <release> <revision>, helm revert, kubectl rollout undo]
    answer: 1
    explain: helm history 查看 revision，helm rollback 回滚。
  - q: Kustomize 为所有资源添加标签的字段是？
    options: [labels / commonLabels, namePrefix, patches, images]
    answer: 0
    explain: labels（或旧版 commonLabels）为所有资源添加标签。
  - q: Kube-OVN 本身在 CloudLab 中通过什么安装？
    options: [Kustomize, 官方 install.sh（固定 release tag）, 手动 kubectl, Operator Hub]
    answer: 1
    explain: provision.sh 下载固定 tag 的官方 install.sh 并记录其 SHA-256；Kube-OVN 也提供 Helm Chart，可作为替代方式。
references:
  - { title: Helm, url: "https://helm.sh/docs/" }
  - { title: Kustomize, url: "https://kubectl.docs.kubernetes.io/references/kustomize/" }
  - { title: Kube-OVN Helm, url: "https://kubeovn.github.io/docs/stable/en/start/one-step-install/" }
---

## 技术原理

- **Helm**：模板 + values → 渲染出清单，记录 release 历史，支持升级与回滚。
- **Kustomize**：无模板，基于 base + overlay 的补丁合并，`kubectl apply -k` 原生支持。

CloudLab 用 Helm 安装可选的第三方组件（ingress-nginx 等，按需安装；Kube-OVN 使用其官方 install.sh），用 Kustomize 组织实验清单（`infrastructure/kustomize`）。

## 实际使用场景

- 用 Helm 安装社区组件并固定版本。
- 用 Kustomize 管理 dev / stg / prod 的副本数、资源限制差异。

## 环境准备

CloudLab 虚拟机已安装固定版本的 Helm（版本见 `infrastructure/versions.env`）。Kustomize 使用 kubectl 内置版本，无需单独安装。实验清单位于 `infrastructure/kustomize`。

## 操作命令

```bash
helm list -A
kubectl kustomize infrastructure/kustomize/overlays/lab
kubectl apply -k infrastructure/kustomize/overlays/lab
```

## 配置文件

`infrastructure/kustomize/overlays/lab/kustomization.yaml`：

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../../base
namespace: cl-kustomize
labels:
  - pairs:
      cloudlab.io/managed: "true"
      cloudlab.io/lab: lesson23
    includeSelectors: false
patches:
  - target: { kind: Deployment, name: echo }
    patch: |-
      - op: replace
        path: /spec/replicas
        value: 2
```

## 命令解释

- `helm history`：查看 release 的每次变更。
- `kubectl kustomize`：只渲染不应用，适合审阅。
- `includeSelectors: false`：标签不加入 selector，避免修改不可变字段。

## 预期执行结果

```text
deployment.apps/echo created
kubectl -n cl-kustomize get deploy echo → READY 2/2
```

## 自动化验证

```bash
kubectl -n cl-kustomize get deploy echo -o jsonpath='{.metadata.labels.cloudlab\.io/managed}'   # true
```

## 常见错误

- 修改 Deployment selector 导致 apply 失败（selector 不可变）。
- `helm upgrade` 未带上次的 values，配置被重置（使用 `-f values.yaml` 或 `--reuse-values` 需谨慎）。

## 故障排查

```bash
helm -n <ns> get values <release>
helm template <chart> -f values.yaml | kubectl diff -f -
```

## 课后练习

1. 新建 `overlays/stg`，副本数为 3。
2. 解释 Helm 的 `--atomic` 选项。

## 实验清理

```bash
kubectl delete -k infrastructure/kustomize/overlays/lab
```
