---
id: 22
slug: load-balancing-ingress
stage: 5
title: 负载均衡与 Ingress（L4 / L7）
titleEn: Load balancing and Ingress (L4/L7)
titleJa: ロードバランサーと Ingress（L4/L7）
minutes: 60
osi: [4, 7]
objectives:
  - 区分 L4（NLB）与 L7（ALB）负载均衡
  - 使用 Service、Kube-OVN 负载均衡与 Ingress 暴露应用
  - 理解健康检查与会话保持
prerequisites:
  - Lesson 4
glossary:
  - { zh: 四层负载均衡, en: L4 load balancer, ja: L4 ロードバランサー, desc: 基于 IP 和端口转发，不解析 HTTP }
  - { zh: 七层负载均衡, en: L7 load balancer, ja: L7 ロードバランサー, desc: 基于 URL、Host、Header 等应用层信息转发 }
  - { zh: 入口, en: Ingress, ja: Ingress, desc: Kubernetes 中定义 HTTP 路由规则的对象 }
quiz:
  - q: 根据 URL 路径 /api 和 /web 分发到不同后端，需要？
    options: [L4 负载均衡, L7 负载均衡 / Ingress, DNS 轮询, NAT]
    answer: 1
    explain: 路径属于 HTTP 层信息。
  - q: Kube-OVN 中 ClusterIP Service 默认由什么实现？
    options: [只能 kube-proxy, OVN 负载均衡（可替代 kube-proxy 功能）, Ingress, CoreDNS]
    answer: 1
    explain: Kube-OVN 把 Service 写入 OVN Load_Balancer 表，在逻辑交换机上做 DNAT。
  - q: 健康检查失败的后端会？
    options: [继续接收流量, 被移出后端列表, 被删除, 重启负载均衡器]
    answer: 1
    explain: 负载均衡器只把流量发往健康后端；Kubernetes 中由 readinessProbe 控制 EndpointSlice。
references:
  - { title: Kubernetes Ingress, url: "https://kubernetes.io/docs/concepts/services-networking/ingress/" }
  - { title: ingress-nginx, url: "https://kubernetes.github.io/ingress-nginx/" }
  - { title: AWS Elastic Load Balancing, url: "https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html" }
---

## 技术原理

| | L4 | L7 |
| --- | --- | --- |
| 云服务 | AWS NLB、OCI Network LB、Azure LB、GCP Network LB | AWS ALB、OCI LB、Azure App Gateway、GCP HTTP(S) LB |
| 本地 | Service（OVN LB）、LoadBalancer + MetalLB（可选） | Ingress Controller（ingress-nginx） |
| 依据 | 五元组 | Host、Path、Header、Cookie |

Kube-OVN 把 Service 实现为 OVN Load_Balancer，在 Pod 所在的逻辑交换机上完成 DNAT；`readinessProbe` 失败的 Pod 从 EndpointSlice 中移除。

## 实际使用场景

- L4：数据库代理、MQTT、gRPC 直通。
- L7：一个域名下多个微服务、TLS 终止、基于路径的灰度发布。

## 环境准备

Lesson 4 的 `web` Deployment。Ingress Controller 为可选组件：`./cloudlab lab start 22` 时按需安装固定版本的 ingress-nginx。

## 操作命令

```bash
kubectl -n cl-lesson04 get svc web -o yaml
kubectl ko exec nbctl -- lb-list | grep cl-lesson04
kubectl -n cl-lesson04 apply -f - <<'YAML'
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
  labels: { cloudlab.io/managed: "true", cloudlab.io/lab: lesson22 }
spec:
  ingressClassName: nginx
  rules:
    - host: web.cloudlab.test
      http:
        paths:
          - path: /
            pathType: Prefix
            backend: { service: { name: web, port: { number: 80 } } }
YAML
curl -H 'Host: web.cloudlab.test' http://<ingress-node-ip>:<nodeport>/
```

## 配置文件

上面的 Ingress 资源。`.test` 是 RFC 6761 保留的测试顶级域名，不会与真实域名冲突。

## 命令解释

- `lb-list`：查看 OVN 中的负载均衡 VIP 与后端。
- `ingressClassName`：选择 Ingress Controller。
- `-H 'Host: ...'`：在没有 DNS 的情况下指定虚拟主机。

## 预期执行结果

```text
UUID    LB                    PROTO   VIP              IPs
...     cluster-tcp-loadbalancer tcp  10.96.123.45:80  10.16.0.12:8080,10.16.0.13:8080
```

## 自动化验证

```bash
kubectl -n cl-lesson04 get ingress web -o jsonpath='{.status.loadBalancer}'
curl -fsS -H 'Host: web.cloudlab.test' http://<ip>:<port>/ >/dev/null && echo PASS
```

## 常见错误

- Ingress 没有 ingressClassName，没有任何 Controller 处理。
- Service targetPort 与容器端口不一致（故障场景 apigw-502 的同类问题）。

## 故障排查

```bash
kubectl -n ingress-nginx logs deploy/ingress-nginx-controller --tail=50
kubectl -n cl-lesson04 get endpointslices
kubectl ko trace pod/<pod> -n cl-lesson04 --target <svc-ip> --protocol tcp --dst-port 80
```

## 课后练习

1. 为 `/api` 增加第二个后端服务。
2. 让一个 Pod 的 readinessProbe 失败，观察 OVN LB 后端列表变化。

## 实验清理

```bash
kubectl -n cl-lesson04 delete ingress web
```
