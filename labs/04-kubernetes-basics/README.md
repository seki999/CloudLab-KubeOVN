---
id: 4
slug: kubernetes-basics
stage: 1
title: Kubernetes 基础
titleEn: Kubernetes fundamentals
titleJa: Kubernetes 基礎
minutes: 70
osi: [3, 4, 7]
objectives:
  - 掌握 Pod、Deployment、Service、Namespace 的关系
  - 理解 kubeadm 集群的控制面组件
  - 用 Label 标记和清理实验资源
prerequisites:
  - Lesson 3
glossary:
  - { zh: 容器组, en: Pod, ja: Pod, desc: Kubernetes 最小调度单位，共享网络命名空间 }
  - { zh: 服务, en: Service, ja: Service, desc: 为一组 Pod 提供稳定虚拟 IP 与负载均衡 }
  - { zh: 标签, en: Label, ja: ラベル, desc: 附加在对象上的键值对，用于选择和归属判断 }
quiz:
  - q: Service 通过什么找到后端 Pod？
    options: [Pod 名称, Label Selector, Node 名称, 镜像名]
    answer: 1
    explain: Service 的 selector 匹配 Pod 的 Label，生成 EndpointSlice。
  - q: CloudLab 清理实验资源时依据什么判断归属？
    options: [创建时间, cloudlab.io/managed=true 等专用 Label, 命名空间是否为 default, 资源大小]
    answer: 1
    explain: 删除前验证资源带有项目专用 Label，避免误删其他资源。
  - q: kubeadm 集群中保存集群状态的组件是？
    options: [kubelet, etcd, kube-proxy, CoreDNS]
    answer: 1
    explain: etcd 是控制面的键值存储。
references:
  - { title: Kubernetes Concepts, url: "https://kubernetes.io/docs/concepts/" }
  - { title: kubeadm, url: "https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/" }
liveLab: true
---

## 技术原理

kubeadm 集群的控制面包括 kube-apiserver、etcd、kube-scheduler 和 kube-controller-manager，每个节点运行 kubelet 和容器运行时。

- **Pod**：一组共享网络命名空间的容器。Kube-OVN 为每个 Pod 分配子网中的 IP。
- **Deployment**：声明副本数，由 ReplicaSet 保证。
- **Service**：稳定的 ClusterIP，通过 Label Selector 选择后端。
- **Namespace**：逻辑隔离与配额边界。在 Kube-OVN 中，Namespace 可以绑定到某个 Subnet。

## 实际使用场景

- 云上托管 Kubernetes 的工作负载与本地完全一致，学到的 YAML 可以直接迁移。
- ResourceQuota 和 LimitRange 用于限制实验资源，防止耗尽虚拟机。

## 环境准备

CloudLab 虚拟机中 `kubectl config current-context` 应为 `cloudlab`。

## 操作命令

```bash
kubectl apply -f labs/04-kubernetes-basics/manifests/app.yaml
kubectl -n cl-lesson04 get pods -o wide
kubectl -n cl-lesson04 get svc,endpointslices
kubectl -n cl-lesson04 run cl-client --rm -it --image=busybox:1.36 --restart=Never -- wget -qO- http://web
```

## 配置文件

`manifests/app.yaml`：Namespace（带 ResourceQuota）、Deployment 和 Service，所有对象都带 `cloudlab.io/managed: "true"` 与 `cloudlab.io/lab: lesson04` 标签。

## 命令解释

- `get pods -o wide`：显示 Pod IP 和所在节点（Pod IP 来自 Kube-OVN 默认子网 ovn-default）。
- `endpointslices`：Service 选中的后端地址。
- `run --rm -it`：临时客户端 Pod，退出后自动删除。

## 预期执行结果

```text
NAME                  READY   STATUS    IP
web-6d4cf56db6-abcde  1/1     Running   10.16.0.12
...
<html>... Welcome to nginx ...
```

## 自动化验证

```bash
bash labs/04-kubernetes-basics/verify.sh
```

## 常见错误

- 超出 ResourceQuota：Deployment 无法创建 Pod，`kubectl describe rs` 显示 `exceeded quota`。
- Service selector 与 Pod Label 不一致：EndpointSlice 为空（见故障场景 no-endpoint）。

## 故障排查

```bash
kubectl -n cl-lesson04 describe pod -l app=web
kubectl -n cl-lesson04 get events --sort-by=.lastTimestamp
```

## 课后练习

1. 把副本数改为 3，观察 EndpointSlice 的变化。
2. 修改 Service selector 为错误值，再用 wget 测试并解释现象。

## 实验清理

```bash
kubectl delete ns cl-lesson04
# 或按 Label 清理
kubectl delete ns -l cloudlab.io/lab=lesson04
```
