---
id: 26
slug: storage-database
stage: 5
title: 对象存储与数据库服务
titleEn: Object storage and database services
titleJa: オブジェクトストレージとデータベース
minutes: 60
osi: [7]
objectives:
  - 理解对象存储、块存储、文件存储的区别
  - 在 Kubernetes 中运行 PostgreSQL 并使用 PVC
  - 了解开源 S3 兼容存储的许可证差异
prerequisites:
  - Lesson 23
glossary:
  - { zh: 对象存储, en: Object storage, ja: オブジェクトストレージ, desc: 以桶和对象键访问的存储，通过 HTTP API 读写 }
  - { zh: 持久卷声明, en: PersistentVolumeClaim, ja: PVC, desc: Pod 申请持久存储的方式 }
  - { zh: 托管数据库, en: Managed database, ja: マネージドデータベース, desc: 由云厂商负责备份、补丁、高可用的数据库服务 }
quiz:
  - q: 存储应用日志归档、图片等非结构化数据最合适的是？
    options: [块存储, 对象存储, etcd, ConfigMap]
    answer: 1
    explain: 对象存储容量大、按对象访问，适合非结构化数据。
  - q: 选择本地 S3 兼容存储时需要注意？
    options: [只看性能, 许可证与分发方式（例如 AGPL）, 颜色, 无需注意]
    answer: 1
    explain: 本项目记录每个组件的许可证；MinIO 为 AGPL-3.0 且分发方式有变化，可选 Garage 或 SeaweedFS。
  - q: 数据库 Pod 重建后数据不丢失依赖于？
    options: [emptyDir, PVC 绑定的持久卷, ConfigMap, 镜像层]
    answer: 1
    explain: emptyDir 随 Pod 删除。
references:
  - { title: Kubernetes Persistent Volumes, url: "https://kubernetes.io/docs/concepts/storage/persistent-volumes/" }
  - { title: Garage, url: "https://garagehq.deuxfleurs.fr/documentation/" }
  - { title: SeaweedFS, url: "https://github.com/seaweedfs/seaweedfs" }
  - { title: PostgreSQL, url: "https://www.postgresql.org/docs/" }
---

## 技术原理

| 类型 | 云服务 | 本地对应 |
| --- | --- | --- |
| 对象 | S3、OCI Object Storage、Blob、GCS | Garage（AGPL-3.0）/ SeaweedFS（Apache-2.0），部分 S3 API 兼容 |
| 块 | EBS、Block Volume、Managed Disk、PD | local-path-provisioner PVC |
| 数据库 | RDS、OCI Base DB / Autonomous、Azure Database、Cloud SQL | PostgreSQL StatefulSet |

本地实现**不提供**托管数据库的自动备份、跨可用区复制与补丁管理。

## 实际使用场景

- 设备监控项目把原始数据存入对象存储，聚合结果存入 PostgreSQL。
- 数据库放在 database 子网，只允许应用安全组访问（Lesson 11）。

## 环境准备

CloudLab 集群默认安装 local-path-provisioner（StorageClass `local-path`）。

## 操作命令

```bash
kubectl create ns cl-db && kubectl label ns cl-db cloudlab.io/managed=true cloudlab.io/lab=lesson26
kubectl -n cl-db create secret generic cl-pg --from-literal=password="$(openssl rand -hex 16)"
kubectl -n cl-db apply -f - <<'YAML'
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: pg
  labels: { cloudlab.io/managed: "true", cloudlab.io/lab: lesson26 }
spec:
  serviceName: pg
  replicas: 1
  selector: { matchLabels: { app: pg } }
  template:
    metadata: { labels: { app: pg } }
    spec:
      containers:
        - name: pg
          image: postgres:17-alpine
          env:
            - name: POSTGRES_PASSWORD
              valueFrom: { secretKeyRef: { name: cl-pg, key: password } }
          resources:
            requests: { cpu: 100m, memory: 256Mi }
            limits: { cpu: 500m, memory: 512Mi }
          volumeMounts: [{ name: data, mountPath: /var/lib/postgresql/data }]
  volumeClaimTemplates:
    - metadata: { name: data }
      spec: { accessModes: [ReadWriteOnce], resources: { requests: { storage: 2Gi } } }
YAML
kubectl -n cl-db get pvc,pods
```

## 配置文件

上面的 StatefulSet。密码由 `openssl rand` 在运行时生成并存入 Secret，不写入仓库。

## 命令解释

- `volumeClaimTemplates`：每个副本自动创建一个 PVC。
- `secretKeyRef`：从 Secret 注入密码。

## 预期执行结果

```text
NAME                        STATUS   VOLUME     CAPACITY   STORAGECLASS
persistentvolumeclaim/data-pg-0   Bound    pvc-...    2Gi        local-path
pod/pg-0   1/1   Running
```

## 自动化验证

```bash
kubectl -n cl-db exec pg-0 -- psql -U postgres -c 'create table t(x int); insert into t values (1);'
kubectl -n cl-db delete pod pg-0 && kubectl -n cl-db wait --for=condition=Ready pod/pg-0 --timeout=120s
kubectl -n cl-db exec pg-0 -- psql -U postgres -tc 'select count(*) from t'   # 1
```

## 常见错误

- 没有默认 StorageClass，PVC 一直 Pending。
- 数据库连接超时：安全组或 NetworkPolicy 阻断 5432（故障场景 db-timeout）。

## 故障排查

```bash
kubectl -n cl-db describe pvc data-pg-0
kubectl -n cl-db logs pg-0
```

## 课后练习

1. 在模拟器中确认 Internet 无法访问 `i-aws-db`，并解释是哪些配置共同实现的。
2. 比较 Garage 与 SeaweedFS 的许可证与 S3 API 兼容范围。

## 实验清理

```bash
kubectl delete ns cl-db   # PVC 与数据一并删除
```
