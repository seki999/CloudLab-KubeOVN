---
id: 11
slug: security-groups
stage: 2
title: 安全组（有状态防火墙）
titleEn: Security groups (stateful firewall)
titleJa: セキュリティグループ（ステートフル）
minutes: 60
osi: [3, 4]
objectives:
  - 设计 Web / App / DB 三层安全组，使用安全组引用而不是 IP
  - 理解有状态防火墙不需要为返回流量写规则
  - 在 Kube-OVN 中使用 SecurityGroup CRD 并绑定到 Pod
prerequisites:
  - Lesson 10
glossary:
  - { zh: 安全组, en: Security group, ja: セキュリティグループ, desc: 绑定在实例上的有状态允许规则集合 }
  - { zh: 有状态, en: Stateful, ja: ステートフル, desc: 允许的连接的返回流量自动放行 }
  - { zh: 安全组引用, en: SG reference, ja: SG 参照, desc: 规则的来源是另一个安全组的成员，而不是 CIDR }
quiz:
  - q: 安全组规则中有 deny 吗（AWS）？
    options: [有, 没有，只有 allow]
    answer: 1
    explain: AWS 安全组只能写允许规则，未匹配即拒绝。
  - q: 数据库安全组的来源写成 sg-app 而不是 10.10.2.0/24 的好处？
    options: [更快, 应用扩容到其他子网时规则无需修改, 节省费用, 支持 UDP]
    answer: 1
    explain: 引用安全组跟随实例成员，而不是地址。
  - q: Kube-OVN 中如何把 SecurityGroup 绑定到 Pod？
    options: [Pod 注解 ovn.kubernetes.io/security_groups, Namespace Label, Service 字段, NetworkPolicy]
    answer: 0
    explain: 同时需要 ovn.kubernetes.io/port_security 为 "true"。
references:
  - { title: AWS Security groups, url: "https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html" }
  - { title: OCI Network Security Groups, url: "https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/networksecuritygroups.htm" }
  - { title: Kube-OVN SecurityGroup, url: "https://kubeovn.github.io/docs/stable/en/guide/security-group/" }
browserLab: security-group-tiers
diagram: aws-single
liveLab: true
---

## 技术原理

安全组是绑定在网卡上的**有状态**防火墙：允许的请求会创建连接跟踪（conntrack）条目，返回流量自动放行。

三层架构的最小权限设计：

| 安全组 | 入方向 |
| --- | --- |
| sg-web | tcp 80/443 from 0.0.0.0/0 |
| sg-app | tcp 8080 from **sg-web** |
| sg-db | tcp 5432 from **sg-app** |

Kube-OVN 的 `SecurityGroup` CRD 生成 OVN Port Group 与 ACL；Pod 通过注解加入安全组：

```yaml
ovn.kubernetes.io/port_security: "true"
ovn.kubernetes.io/security_groups: cl-sg-db
```

## 实际使用场景

- 只允许负载均衡器访问应用端口。
- 只允许堡垒机安全组 SSH 到其他实例。

## 环境准备

浏览器：Lab Center → `security-group-tiers`。真实集群：完成 Lesson 6。

## 操作命令

```bash
kubectl apply -f labs/11-security-groups/manifests/sg.yaml
kubectl get sg
kubectl -n cl-aws-private get pod cl-db -o jsonpath='{.metadata.annotations}' | jq
bash labs/11-security-groups/verify.sh
```

## 配置文件

```yaml
apiVersion: kubeovn.io/v1
kind: SecurityGroup
metadata:
  name: cl-sg-db
spec:
  allowSameGroupTraffic: true
  ingressRules:
    - ipVersion: ipv4
      policy: allow
      priority: 10
      protocol: tcp
      portRangeMin: 5432
      portRangeMax: 5432
      remoteType: securityGroup
      remoteSecurityGroup: cl-sg-app
```

## 命令解释

- `remoteType: securityGroup`：来源为另一个安全组的成员。
- `priority`：Kube-OVN 安全组规则支持优先级（1–200，越小越优先），不同于 AWS。
- `allowSameGroupTraffic`：同组成员之间互通。

## 预期执行结果

```text
cl-app → cl-db:5432   OK
cl-web → cl-db:5432   timed out
```

## 自动化验证

- 浏览器：Internet → Web 80 成功；Web → App 8080 成功；Web → DB 5432 失败；App → DB 5432 成功。
- 真实集群：`verify.sh` 用 `nc` 从两个 Pod 测试。

## 常见错误

- 忘记 `port_security: "true"`：安全组不生效。
- 安全组规则写成 0.0.0.0/0：最小权限失效。
- 以为需要为返回流量写出方向规则：安全组有状态，不需要。

## 故障排查

```bash
kubectl ko exec nbctl -- pg-list | grep cl-sg
kubectl ko exec nbctl -- acl-list pg.cl.sg.db   # 名称以实际 Port Group 为准
kubectl ko trace pod/cl-web -n cl-aws-public --target 10.10.2.20 --protocol tcp --dst-port 5432
```

## 课后练习

1. 为堡垒机创建 sg-mgmt，只允许它 SSH 到 sg-app。
2. 在模拟器中把 sg-db 的来源改为 CIDR 10.10.2.0/24，比较两种写法的差异。

## 实验清理

```bash
kubectl delete -f labs/11-security-groups/manifests/sg.yaml
```
