---
id: 25
slug: api-gateway-serverless
stage: 5
title: API Gateway 与 Serverless
titleEn: API gateway and serverless
titleJa: API Gateway とサーバーレス
minutes: 70
osi: [7]
objectives:
  - 理解 API Gateway 的路由、认证、限流功能
  - 理解事件驱动与按需扩缩的 Serverless 模型
  - 使用 Apache APISIX 与 Knative（可选组件）搭建本地等价实验
prerequisites:
  - Lesson 22
glossary:
  - { zh: API 网关, en: API Gateway, ja: API ゲートウェイ, desc: 统一的 API 入口，负责路由、认证、限流 }
  - { zh: 无服务器, en: Serverless, ja: サーバーレス, desc: 按请求运行函数，无需管理服务器，可缩容到零 }
  - { zh: 冷启动, en: Cold start, ja: コールドスタート, desc: 从零实例扩容时首次请求的额外延迟 }
quiz:
  - q: API Gateway 返回 403 的常见原因是？
    options: [后端崩溃, 认证/授权失败或 API Key 缺失, DNS 失败, MTU]
    answer: 1
    explain: 403 来自网关的认证或授权插件；502 通常是后端问题。
  - q: Knative Serving 缩容到零后，第一个请求会？
    options: [失败, 经历冷启动延迟, 被永久缓存, 跳过认证]
    answer: 1
    explain: Activator 缓存请求，等待 Pod 启动后转发。
  - q: CloudLab 的本地 Serverless 与 AWS Lambda 的关系是？
    options: [API 完全兼容, 功能对应的教学等价物，API 不兼容, 是同一个产品, 只是名字不同]
    answer: 1
    explain: 所有本地实现都明确标注与真实云服务的差异。
references:
  - { title: Apache APISIX, url: "https://apisix.apache.org/docs/" }
  - { title: Knative Serving, url: "https://knative.dev/docs/serving/" }
  - { title: AWS API Gateway, url: "https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html" }
  - { title: OCI Functions, url: "https://docs.oracle.com/en-us/iaas/Content/Functions/Concepts/functionsoverview.htm" }
---

## 技术原理

请求路径：客户端 → API Gateway（认证、限流、路由）→ 后端服务或函数。

| 云服务 | 本地对应（可选组件，按需安装） |
| --- | --- |
| AWS API Gateway / OCI API Gateway / Azure API Management / GCP API Gateway | Apache APISIX（Apache-2.0） |
| AWS Lambda / OCI Functions / Azure Functions / Cloud Run functions | Knative Serving（Apache-2.0） |

差异：本地组件不提供云厂商的 IAM 集成、计费与全球边缘节点；Knative 以容器为单位，而非 Lambda 的 zip 包运行时。

## 实际使用场景

- 设备数据上报 API：网关校验 API Key，转发到处理函数。
- 低频任务：函数缩容到零，节约资源。

## 环境准备

`./cloudlab lab start 25` 按需安装 APISIX 与 Knative Serving（固定版本，资源受限）。Lite Profile 内存不足时只安装 APISIX。

## 操作命令

```bash
kubectl -n cl-serverless apply -f - <<'YAML'
apiVersion: serving.knative.dev/v1
kind: Service
metadata:
  name: hello
  labels: { cloudlab.io/managed: "true", cloudlab.io/lab: lesson25 }
spec:
  template:
    spec:
      containers:
        - image: ghcr.io/knative/helloworld-go:latest
          env: [{ name: TARGET, value: CloudLab }]
YAML
kubectl -n cl-serverless get ksvc hello
kubectl -n cl-serverless get pods -w
```

## 配置文件

APISIX 路由（key-auth + 限流）：

```yaml
apiVersion: apisix.apache.org/v2
kind: ApisixRoute
metadata:
  name: device-api
spec:
  http:
    - name: ingest
      match: { paths: ["/v1/metrics"] }
      backends: [{ serviceName: device-api, servicePort: 80 }]
      plugins:
        - name: key-auth
          enable: true
        - name: limit-count
          enable: true
          config: { count: 100, time_window: 60, rejected_code: 429 }
```

## 命令解释

- `ksvc`：Knative Service，自动创建 Revision、Route 与按需扩缩。
- `key-auth`：要求请求携带 API Key（Key 存在 ApisixConsumer 的 Secret 中，不写入源码）。
- `limit-count`：每 60 秒 100 次，超过返回 429。

## 预期执行结果

```text
NAME    URL                                       READY
hello   http://hello.cl-serverless.example.com    True
# 60 秒无请求后 Pod 数降为 0
```

## 自动化验证

```bash
curl -s -o /dev/null -w '%{http_code}' http://<gw>/v1/metrics            # 401（无 Key）
curl -s -o /dev/null -w '%{http_code}' -H "apikey: $KEY" http://<gw>/v1/metrics   # 200
```

## 常见错误

- 缺少 API Key：401/403（故障场景 apigw-403）。
- 后端 Service 端口错误：502（故障场景 apigw-502）。
- 函数 ServiceAccount 权限不足（故障场景 serverless-permission）。

## 故障排查

```bash
kubectl -n apisix logs deploy/apisix --tail=50
kubectl -n cl-serverless describe ksvc hello
kubectl -n knative-serving logs deploy/activator --tail=20
```

## 课后练习

1. 测量冷启动与热启动的延迟差。
2. 为 `/v1/metrics` 增加 JSON Schema 校验插件。

## 实验清理

```bash
kubectl delete ns cl-serverless
./cloudlab cleanup --lab 25   # 可选组件按需卸载
```
