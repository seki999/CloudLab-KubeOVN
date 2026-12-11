---
id: 24
slug: dns-tls
stage: 5
title: DNS、服务发现与 TLS
titleEn: DNS, service discovery and TLS
titleJa: DNS・サービスディスカバリ・TLS
minutes: 60
osi: [5, 6, 7]
objectives:
  - 理解 CoreDNS 与 Kubernetes 服务发现
  - 理解 TLS 握手、证书链与过期
  - 对比 Route 53 / OCI DNS / Azure DNS / Cloud DNS 的私有区域
prerequisites:
  - Lesson 22
glossary:
  - { zh: 域名系统, en: DNS, ja: DNS, desc: 把名称解析为地址的分布式系统 }
  - { zh: 传输层安全, en: TLS, ja: TLS, desc: 为 TCP 连接提供加密与身份验证 }
  - { zh: 私有托管区域, en: Private hosted zone, ja: プライベートホストゾーン, desc: 只在 VPC 内可解析的 DNS 区域 }
quiz:
  - q: Pod 内解析 web 时，实际查询的完整名称首先是？
    options: [web., web.<namespace>.svc.cluster.local, web.com, web.local]
    answer: 1
    explain: resolv.conf 的 search 域先补全为本 Namespace 的 Service 名。
  - q: 证书过期时客户端通常看到？
    options: [HTTP 404, certificate has expired 错误, DNS NXDOMAIN, TCP RST]
    answer: 1
    explain: TLS 握手阶段验证证书有效期。
  - q: TLS 在教学 OSI 模型中通常被归为？
    options: [L2, L3, L5/L6（介于传输层与应用层之间）, L1]
    answer: 2
    explain: 这是教学分类，TLS 实际运行在 TCP 之上、应用协议之下。
references:
  - { title: DNS for Services and Pods, url: "https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/" }
  - { title: CoreDNS, url: "https://coredns.io/manual/toc/" }
  - { title: cert-manager, url: "https://cert-manager.io/docs/" }
---

## 技术原理

Kubernetes DNS：`<service>.<namespace>.svc.cluster.local` → ClusterIP。Pod 的 `/etc/resolv.conf` 指向 CoreDNS 的 Service IP，并带有 search 域。

TLS 1.3 握手：ClientHello → ServerHello + 证书 + Finished → 客户端验证证书链（签发者、有效期、主机名）。私有实验中使用自签 CA（cert-manager 可选安装），不需要公网证书。

## 实际使用场景

- 微服务通过 Service 名互相调用。
- 云中私有 DNS 区域让 VPC 内使用内部域名。
- 证书过期是生产事故的常见原因（故障场景 tls-expired）。

## 环境准备

Lesson 4 的 `web` Service；节点上有 `openssl`。

## 操作命令

```bash
kubectl -n cl-lesson04 run cl-dns --rm -it --image=busybox:1.36 --restart=Never -- sh -c 'cat /etc/resolv.conf; nslookup web'
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=web.cloudlab.test" -keyout /tmp/cl.key -out /tmp/cl.crt
openssl x509 -in /tmp/cl.crt -noout -subject -dates
kubectl -n cl-lesson04 create secret tls cl-web-tls --cert=/tmp/cl.crt --key=/tmp/cl.key
kubectl -n cl-lesson04 label secret cl-web-tls cloudlab.io/managed=true
```

## 配置文件

为 Lesson 22 的 Ingress 增加 TLS：

```yaml
spec:
  tls:
    - hosts: [web.cloudlab.test]
      secretName: cl-web-tls
```

## 命令解释

- `nslookup web`：观察 search 域补全后的完整名称。
- `openssl req -x509 -days 1`：生成 1 天有效的自签证书（仅实验用，私钥不要提交到 Git）。
- `x509 -dates`：查看 notBefore / notAfter。

## 预期执行结果

```text
search cl-lesson04.svc.cluster.local svc.cluster.local cluster.local
Name:   web.cl-lesson04.svc.cluster.local
Address: 10.96.123.45
notAfter=... (明天)
```

## 自动化验证

```bash
curl -k --resolve web.cloudlab.test:443:<ingress-ip> https://web.cloudlab.test/ -o /dev/null -w '%{http_code}\n'
```

## 常见错误

- 跨 Namespace 只写 Service 短名。
- 证书 CN/SAN 与访问域名不一致。

## 故障排查

```bash
kubectl -n kube-system logs -l k8s-app=kube-dns --tail=20
openssl s_client -connect <ip>:443 -servername web.cloudlab.test </dev/null | openssl x509 -noout -dates
```

## 课后练习

1. 在模拟器中运行 `dns-failure` 与 `tls-expired` 故障场景。
2. 解释 ndots:5 对外部域名解析性能的影响。

## 实验清理

```bash
kubectl -n cl-lesson04 delete secret cl-web-tls
rm -f /tmp/cl.key /tmp/cl.crt
```
