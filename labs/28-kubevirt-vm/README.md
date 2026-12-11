---
id: 28
slug: kubevirt-vm
stage: 6
title: KubeVirt 虚拟机（可选模块）
titleEn: KubeVirt virtual machines (optional)
titleJa: KubeVirt 仮想マシン（オプション）
minutes: 70
osi: [1, 2, 3]
objectives:
  - 理解 KubeVirt 在 Kubernetes 中运行虚拟机的原理
  - 检查嵌套虚拟化与 /dev/kvm
  - 让 VM 接入 Kube-OVN 子网并使用固定 IP
prerequisites:
  - Lesson 6
glossary:
  - { zh: 嵌套虚拟化, en: Nested virtualization, ja: ネストされた仮想化, desc: 在虚拟机中再运行虚拟机，需要宿主机开启 }
  - { zh: 虚拟机实例, en: VirtualMachineInstance, ja: VMI, desc: KubeVirt 中正在运行的虚拟机对象 }
  - { zh: 云初始化, en: cloud-init, ja: cloud-init, desc: 虚拟机首次启动时的初始化配置 }
quiz:
  - q: 在 Hyper-V 虚拟机中运行 KubeVirt 需要先？
    options: [什么都不需要, 在宿主机为该 VM 开启 ExposeVirtualizationExtensions 并确认 /dev/kvm 存在, 安装 VirtualBox, 关闭 Kube-OVN]
    answer: 1
    explain: 安装脚本在启用 KubeVirt 前检查嵌套虚拟化与 /dev/kvm。
  - q: KubeVirt 是否默认安装？
    options: [是, 否，按需安装的可选模块]
    answer: 1
    explain: 遵循"不默认安装可选组件"的原则。
  - q: 没有 /dev/kvm 时 KubeVirt 可以？
    options: [无法运行任何 VM, 使用软件模拟（useEmulation），性能很差，仅用于演示, 自动启用 KVM, 改用容器]
    answer: 1
    explain: useEmulation 只适合功能演示。
references:
  - { title: KubeVirt, url: "https://kubevirt.io/user-guide/" }
  - { title: Hyper-V nested virtualization, url: "https://learn.microsoft.com/virtualization/hyper-v-on-windows/user-guide/nested-virtualization" }
  - { title: Kube-OVN with KubeVirt, url: "https://kubeovn.github.io/docs/stable/en/kubevirt/static-ip/" }
---

## 技术原理

KubeVirt 为每个 VM 创建一个 `virt-launcher` Pod，在其中用 QEMU/KVM 运行虚拟机。VM 的网卡通过 Pod 网络接入 Kube-OVN，因此 VM 可以像 Pod 一样属于某个 Subnet、使用固定 IP 和安全组；Kube-OVN 支持 VM 迁移时保持 IP。

在 Windows 11 + Hyper-V 环境中需要嵌套虚拟化：

```powershell
Set-VMProcessor -VMName CloudLab-KubeOVN -ExposeVirtualizationExtensions $true   # 需要 VM 关机，安装脚本会先询问
```

## 实际使用场景

- 迁移无法容器化的传统应用。
- 模拟云中的 EC2 / OCI Compute 实例。

## 环境准备

```bash
./cloudlab doctor --kubevirt    # 检查 /dev/kvm、CPU 标志 vmx/svm 与可用内存
./cloudlab install --profile full --with kubevirt
```

## 操作命令

```bash
kubectl -n cl-aws-private apply -f - <<'YAML'
apiVersion: kubevirt.io/v1
kind: VirtualMachine
metadata:
  name: cl-vm
  labels: { cloudlab.io/managed: "true", cloudlab.io/lab: lesson28 }
spec:
  runStrategy: Always
  template:
    metadata:
      annotations:
        ovn.kubernetes.io/ip_address: 10.10.2.50
    spec:
      domain:
        cpu: { cores: 1 }
        resources: { requests: { memory: 512Mi } }
        devices:
          disks: [{ name: root, disk: { bus: virtio } }]
          interfaces: [{ name: default, bridge: {} }]
      networks: [{ name: default, pod: {} }]
      volumes:
        - name: root
          containerDisk: { image: quay.io/containerdisks/fedora:41 }
YAML
kubectl -n cl-aws-private get vmi
virtctl -n cl-aws-private console cl-vm
```

## 配置文件

上面的 VirtualMachine。`bridge: {}` 让 VM 直接获得 Pod 的 IP（10.10.2.50）。

## 命令解释

- `runStrategy: Always`：保持 VM 运行。
- `containerDisk`：以容器镜像分发的只读系统盘（数据在重启后丢失）。
- `virtctl console`：串口控制台。

## 预期执行结果

```text
NAME    AGE   PHASE     IP           NODENAME   READY
cl-vm   60s   Running   10.10.2.50   cloudlab   True
```

## 自动化验证

```bash
kubectl -n cl-aws-private wait vmi/cl-vm --for=condition=Ready --timeout=300s
kubectl -n cl-aws-public exec cl-web -- ping -c 2 10.10.2.50
```

## 常见错误

- 没有 /dev/kvm：VMI 停在 Scheduling，事件显示 `Insufficient devices.kubevirt.io/kvm`。
- 内存不足：Lite Profile 不支持本课。

## 故障排查

```bash
ls -l /dev/kvm; grep -cE 'vmx|svm' /proc/cpuinfo
kubectl -n kubevirt get kubevirt kubevirt -o jsonpath='{.status.phase}'
kubectl -n cl-aws-private logs -l kubevirt.io=virt-launcher
```

## 课后练习

1. 为 VM 加入 Lesson 11 的安全组。
2. 比较 VM 与 Pod 在同一子网中的启动时间。

## 实验清理

```bash
kubectl -n cl-aws-private delete vm cl-vm
./cloudlab cleanup --lab 28   # 可选：卸载 KubeVirt
```
