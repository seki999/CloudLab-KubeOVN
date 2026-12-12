/**
 * Cloud Service Mapping. Local implementations are TEACHING EQUIVALENTS: none of them is
 * API-compatible with the cloud service it stands in for unless explicitly stated.
 */
export type Availability = 'browser' | 'live-planned' | 'live';

export interface ServiceMapping {
  key: string;
  category: 'network' | 'compute' | 'storage' | 'database' | 'integration' | 'security' | 'observability';
  name: string;
  aws: string;
  oci: string;
  azure: string;
  gcp: string;
  local: string;
  osi: number[];
  definition: string;
  useCases: string[];
  providerDiff: string;
  localImpl: string;
  gaps: string[];
  steps: string[];
  example: { lang: 'yaml' | 'hcl' | 'bash'; code: string };
  docs: { title: string; url: string }[];
  /** what CloudLab offers today */
  availability: Availability;
  /** roadmap phase that brings the live lab for this service */
  phase: number;
  license?: string;
}

export const SERVICES: ServiceMapping[] = [
  {
    key: 'vpc',
    category: 'network',
    name: '虚拟私有网络 Virtual Network',
    aws: 'Amazon VPC',
    oci: 'Virtual Cloud Network (VCN)',
    azure: 'Virtual Network (VNet)',
    gcp: 'VPC Network',
    local: 'Kube-OVN Vpc (OVN Logical Router)',
    osi: [3],
    definition: '在共享物理网络上为租户隔离出的私有三层网络，拥有独立的地址空间、路由与安全策略。',
    useCases: ['多租户隔离', '按环境（dev/stg/prod）划分网络', '与本地数据中心互联'],
    providerDiff: 'AWS/OCI/Azure 的 VPC 是区域级并有 CIDR；GCP VPC 是全局资源，CIDR 定义在子网上。OCI 的 VCN 可有多个 CIDR，安全规则分 Security List 与 NSG。',
    localImpl: 'Kube-OVN 的 Vpc CRD 对应一个 OVN 逻辑路由器，不同 Vpc 之间默认完全隔离，允许地址重叠。',
    gaps: ['没有区域/可用区的物理隔离', 'Kube-OVN 的路由是 VPC 级（一个逻辑路由器），不是子网级路由表', '没有云厂商的配额、计费和 IAM'],
    steps: ['kubectl apply 一个 Vpc', '创建属于该 Vpc 的 Subnet 并绑定 Namespace', '在 Namespace 中部署 Pod 验证 IP 分配'],
    example: {
      lang: 'yaml',
      code: `apiVersion: kubeovn.io/v1
kind: Vpc
metadata:
  name: cl-aws-tokyo-vpc
  labels:
    cloudlab.io/managed: "true"
spec:
  namespaces:
  - cl-aws-public-1a`,
    },
    docs: [
      { title: 'Amazon VPC', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html' },
      { title: 'OCI Networking Overview', url: 'https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/overview.htm' },
      { title: 'Azure Virtual Network', url: 'https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview' },
      { title: 'Google Cloud VPC', url: 'https://cloud.google.com/vpc/docs/vpc' },
      { title: 'Kube-OVN VPC', url: 'https://kubeovn.github.io/docs/stable/en/vpc/vpc/' },
    ],
    availability: 'browser',
    phase: 2,
  },
  {
    key: 'subnet',
    category: 'network',
    name: '子网 Subnet',
    aws: 'Subnet (AZ scoped)',
    oci: 'Subnet (regional or AD-specific)',
    azure: 'Subnet',
    gcp: 'Subnet (regional)',
    local: 'Kube-OVN Subnet (OVN Logical Switch)',
    osi: [2, 3],
    definition: 'VPC 地址空间中的一段 CIDR，是二层广播域与 IP 地址分配 (IPAM) 的单位。',
    useCases: ['按角色划分 public / private / database / management', '按可用区做冗余'],
    providerDiff: 'AWS 子网绑定单个 AZ，保留 5 个地址；OCI 子网可为区域级，保留 3 个；Azure 保留 5 个；GCP 保留 4 个。',
    localImpl: 'Kube-OVN Subnet 对应一个 OVN 逻辑交换机，通过 spec.namespaces 绑定 Namespace，网关默认为 CIDR 的第一个地址。',
    gaps: ['“Public/Private” 只是教学标签，取决于路由与 NAT 配置', '没有 AZ 故障域'],
    steps: ['创建 Subnet 并指定 vpc、cidrBlock、namespaces', '用 kubectl get subnet 查看 available IPs'],
    example: {
      lang: 'yaml',
      code: `apiVersion: kubeovn.io/v1
kind: Subnet
metadata:
  name: cl-aws-private-1a
spec:
  vpc: cl-aws-tokyo-vpc
  cidrBlock: 10.10.2.0/24
  gateway: 10.10.2.1
  protocol: IPv4
  namespaces:
  - cl-aws-private-1a`,
    },
    docs: [
      { title: 'AWS Subnets', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html' },
      { title: 'Kube-OVN Subnet', url: 'https://kubeovn.github.io/docs/stable/en/guide/subnet/' },
    ],
    availability: 'browser',
    phase: 2,
  },
  {
    key: 'security-group',
    category: 'security',
    name: '安全组 / NSG / 防火墙规则',
    aws: 'Security Group + Network ACL',
    oci: 'Network Security Group + Security List',
    azure: 'Network Security Group (NSG)',
    gcp: 'VPC Firewall Rules / Policies',
    local: 'Kube-OVN SecurityGroup、Subnet ACL、Kubernetes NetworkPolicy',
    osi: [3, 4],
    definition: '基于五元组过滤流量的虚拟防火墙。有状态规则自动放行返回流量；无状态规则需要显式放行。',
    useCases: ['三层应用最小权限', '只允许跳板机 SSH', '数据库只接受应用层访问'],
    providerDiff: 'AWS SG 仅允许规则且有状态，NACL 有序且无状态；Azure NSG 有优先级、允许与拒绝；GCP 防火墙基于网络标签/服务账号；OCI 同时有 Security List（子网级）与 NSG（VNIC 级）。',
    localImpl: 'Kube-OVN SecurityGroup 通过 Pod 注解 ovn.kubernetes.io/security_groups 生效；Subnet.spec.acls 使用 OVN ACL；NetworkPolicy 是 Kubernetes 原生、基于标签的策略。',
    gaps: ['Kube-OVN ACL 语法为 OVN match 表达式，与云厂商规则字段不同', 'NetworkPolicy 无法表达“拒绝”规则（只描述允许）'],
    steps: ['创建 SecurityGroup', '为 Pod 添加 port_security 与 security_groups 注解', '从不同 Pod 测试连通性'],
    example: {
      lang: 'yaml',
      code: `apiVersion: kubeovn.io/v1
kind: SecurityGroup
metadata:
  name: cl-aws-db-sg
spec:
  allowSameGroupTraffic: true
  ingressRules:
  - ipVersion: ipv4
    policy: allow
    priority: 1
    protocol: tcp
    portRangeMin: 5432
    portRangeMax: 5432
    remoteType: securityGroup
    remoteSecurityGroup: cl-aws-app-sg`,
    },
    docs: [
      { title: 'AWS Security Groups', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html' },
      { title: 'AWS Network ACLs', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html' },
      { title: 'Azure NSG', url: 'https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview' },
      { title: 'Kubernetes NetworkPolicy', url: 'https://kubernetes.io/docs/concepts/services-networking/network-policies/' },
    ],
    availability: 'browser',
    phase: 2,
  },
  {
    key: 'route-table',
    category: 'network',
    name: '路由表 Route Table',
    aws: 'Route Table',
    oci: 'Route Table',
    azure: 'Route Table (UDR)',
    gcp: 'Routes',
    local: 'Kube-OVN Vpc staticRoutes / policyRoutes',
    osi: [3],
    definition: '决定数据包下一跳的规则集合，按最长前缀匹配选择路由。',
    useCases: ['默认路由指向 IGW / NAT', '跨 VPC 路由指向 Peering / TGW', 'blackhole 阻断'],
    providerDiff: 'AWS/OCI/Azure 路由表关联到子网；GCP 路由属于 VPC 网络并可按网络标签生效。',
    localImpl: 'Kube-OVN Vpc 的 staticRoutes（按目的）与 policyRoutes（可按源地址匹配）配置逻辑路由器。',
    gaps: ['没有“子网关联路由表”概念，需要用 policyRoutes 模拟按源子网选路'],
    steps: ['在 Vpc.spec.staticRoutes 中添加路由', 'kubectl ko exec nbctl -- lr-route-list <vpc> 查看 OVN 路由'],
    example: {
      lang: 'yaml',
      code: `spec:
  staticRoutes:
  - cidr: 10.50.0.0/16
    nextHopIP: 169.254.100.2
    policy: policyDst`,
    },
    docs: [
      { title: 'AWS Route tables', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html' },
      { title: 'Kube-OVN VPC routes', url: 'https://kubeovn.github.io/docs/stable/en/vpc/vpc/' },
    ],
    availability: 'browser',
    phase: 2,
  },
  {
    key: 'nat',
    category: 'network',
    name: 'NAT Gateway / EIP',
    aws: 'NAT Gateway, Elastic IP',
    oci: 'NAT Gateway, Reserved Public IP',
    azure: 'NAT Gateway, Public IP',
    gcp: 'Cloud NAT, External IP',
    local: 'Kube-OVN VpcNatGateway + IptablesEIP / SNAT / DNAT / FIP',
    osi: [3, 4],
    definition: 'NAT 网关把私有源地址转换为公网地址 (SNAT/PAT)，EIP 提供固定公网地址与 1:1 NAT。',
    useCases: ['私有子网访问 Internet 下载补丁', '对外提供固定出口 IP', '端口映射 (DNAT)'],
    providerDiff: 'AWS NAT GW 是可用区级托管服务；GCP Cloud NAT 是软件定义、无网关实例；Azure NAT Gateway 关联子网。',
    localImpl: 'Kube-OVN VpcNatGateway 以 Pod 形式运行 iptables，需要通过 Multus 连接外部网络（macvlan），并在 kube-system 中配置 ovn-vpc-nat-config。',
    gaps: ['需要额外的外部网络与 Multus，单节点 Lite 环境默认不启用', '没有云厂商的高可用与带宽保证'],
    steps: ['准备外部网络 NetworkAttachmentDefinition', '创建 VpcNatGateway', '创建 IptablesEIP 与 IptablesSnatRule'],
    example: {
      lang: 'yaml',
      code: `apiVersion: kubeovn.io/v1
kind: VpcNatGateway
metadata:
  name: cl-aws-natgw
spec:
  vpc: cl-aws-tokyo-vpc
  subnet: cl-aws-public-1a
  lanIp: 10.10.1.254`,
    },
    docs: [
      { title: 'AWS NAT gateways', url: 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html' },
      { title: 'Kube-OVN VPC (NAT gateway section)', url: 'https://kubeovn.github.io/docs/stable/en/vpc/vpc/' },
    ],
    availability: 'browser',
    phase: 3,
  },
  {
    key: 'peering',
    category: 'network',
    name: 'VPC Peering',
    aws: 'VPC Peering',
    oci: 'Local/Remote Peering (via DRG)',
    azure: 'VNet Peering',
    gcp: 'VPC Network Peering',
    local: 'Kube-OVN Vpc.spec.vpcPeerings',
    osi: [3],
    definition: '在两个 VPC 之间建立私有的点对点连接，不具有传递性。',
    useCases: ['共享服务 VPC', '跨团队网络互通'],
    providerDiff: 'AWS/GCP Peering 不传递；Azure 可通过 Gateway Transit 共享网关；OCI 新架构中通过 DRG 实现。',
    localImpl: 'Kube-OVN 通过在两个逻辑路由器之间建立互联地址 (localConnectIP) 并配置静态路由实现。',
    gaps: ['没有跨账号接受流程', '无 DNS 解析共享'],
    steps: ['两个 Vpc 互相配置 vpcPeerings', '分别添加 staticRoutes 指向对端互联 IP', '跨 VPC ping 验证'],
    example: {
      lang: 'yaml',
      code: `spec:
  vpcPeerings:
  - remoteVpc: cl-aws-shared-vpc
    localConnectIP: 169.254.100.1/30
  staticRoutes:
  - cidr: 10.50.0.0/16
    nextHopIP: 169.254.100.2
    policy: policyDst`,
    },
    docs: [
      { title: 'AWS VPC peering', url: 'https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html' },
      { title: 'Kube-OVN VPC peering', url: 'https://kubeovn.github.io/docs/stable/en/vpc/vpc-peering/' },
    ],
    availability: 'browser',
    phase: 3,
  },
  {
    key: 'transit',
    category: 'network',
    name: 'Transit Gateway / DRG（中转路由）',
    aws: 'Transit Gateway',
    oci: 'Dynamic Routing Gateway (DRG)',
    azure: 'Virtual WAN Hub',
    gcp: 'Network Connectivity Center',
    local: 'FRRouting 路由器 Pod / VM + BGP（教学抽象）',
    osi: [3],
    definition: '集中式区域路由器，连接多个 VPC、VPN 与专线，拥有独立路由表。',
    useCases: ['Hub-and-Spoke 网络', '多 VPC 与本地机房互联'],
    providerDiff: 'TGW 支持多路由表与路由传播；DRG v2 支持导入/导出路由分发；Azure vWAN 是托管 Hub。',
    localImpl: '使用 FRRouting 容器作为中转路由器，与各 VPC 通过互联子网和 BGP 交换路由。浏览器模式中由路由引擎模拟。',
    gaps: ['不是托管服务：无 SLA、无云 API', '路由传播策略需要手工配置 FRR'],
    steps: ['部署 FRR 路由器', '配置 BGP 邻居', '在各 VPC 中把远端 CIDR 指向中转路由器'],
    example: {
      lang: 'bash',
      code: `router bgp 64512
 bgp router-id 10.255.0.1
 neighbor 10.255.1.2 remote-as 31898
 address-family ipv4 unicast
  network 10.10.0.0/16
 exit-address-family`,
    },
    docs: [
      { title: 'AWS Transit Gateway', url: 'https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html' },
      { title: 'OCI DRG', url: 'https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingDRGs.htm' },
      { title: 'FRRouting BGP', url: 'https://docs.frrouting.org/en/latest/bgp.html' },
    ],
    availability: 'browser',
    phase: 3,
  },
  {
    key: 'private-line',
    category: 'network',
    name: '专线 Direct Connect / FastConnect',
    aws: 'Direct Connect, DX Gateway, Private VIF, VGW',
    oci: 'FastConnect',
    azure: 'ExpressRoute',
    gcp: 'Cloud Interconnect',
    local: 'Linux veth / VXLAN 虚拟链路 + FRRouting BGP（教学抽象）',
    osi: [1, 2, 3],
    definition: '从客户网络到云的专用物理连接，通过 VLAN (802.1Q) 上的 BGP 会话交换路由。',
    useCases: ['稳定低延迟的混合云', '大量数据传输', '多云互联（经运营商/交换中心）'],
    providerDiff: 'AWS 用 Private VIF 连接 VGW 或 DXGW；OCI FastConnect 连接 DRG；Azure ExpressRoute 通过 MSEE；GCP 分 Dedicated/Partner Interconnect。',
    localImpl: '用 Linux 网络命名空间间的虚拟链路模拟“专线”，FRR 之间建立 eBGP；可注入延迟/丢包/断线。',
    gaps: ['没有物理链路、LOA、交叉连接与运营商', '仅模拟路由行为，不代表实现了真实 Direct Connect 服务'],
    steps: ['创建两端 FRR 路由器', '配置 eBGP (不同 ASN)', '断开主链路观察 BGP 收敛'],
    example: {
      lang: 'bash',
      code: `# 在 Lab 19 中: 断开东京主线路, 观察路由切换到大阪备线
ip link set dx-tokyo down
vtysh -c 'show ip bgp summary'`,
    },
    docs: [
      { title: 'AWS Direct Connect', url: 'https://docs.aws.amazon.com/directconnect/latest/UserGuide/Welcome.html' },
      { title: 'OCI FastConnect', url: 'https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/fastconnect.htm' },
      { title: 'Azure ExpressRoute', url: 'https://learn.microsoft.com/azure/expressroute/expressroute-introduction' },
      { title: 'Google Cloud Interconnect', url: 'https://cloud.google.com/network-connectivity/docs/interconnect' },
    ],
    availability: 'browser',
    phase: 3,
  },
  {
    key: 'vpn',
    category: 'network',
    name: 'Site-to-Site VPN',
    aws: 'Site-to-Site VPN',
    oci: 'Site-to-Site VPN (IPSec)',
    azure: 'VPN Gateway',
    gcp: 'Cloud VPN (HA VPN)',
    local: 'WireGuard（或 strongSwan IPSec）+ FRRouting',
    osi: [3, 6],
    definition: '在公网上用加密隧道连接两个私有网络。',
    useCases: ['专线备份', '快速的混合云连接'],
    providerDiff: '云厂商 VPN 均为 IPSec/IKEv2；本地实验使用 WireGuard 演示隧道与路由原理。',
    localImpl: 'WireGuard 接口 + 隧道内 BGP。WireGuard 协议与 IPSec 不兼容，仅用于理解封装、MTU 与路由。',
    gaps: ['WireGuard ≠ IPSec，无法直接对接云厂商 VPN 网关'],
    steps: ['生成密钥对', '配置 wg0 接口与 AllowedIPs', '降低 MTU 并验证大包'],
    example: {
      lang: 'bash',
      code: `[Interface]
Address = 169.254.200.1/30
ListenPort = 51820
PrivateKey = <generated-at-runtime>
MTU = 1420

[Peer]
PublicKey = <peer-public-key>
AllowedIPs = 169.254.200.2/32, 10.30.0.0/16`,
    },
    docs: [
      { title: 'AWS Site-to-Site VPN', url: 'https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html' },
      { title: 'WireGuard Quick Start', url: 'https://www.wireguard.com/quickstart/' },
    ],
    availability: 'browser',
    phase: 3,
  },
  {
    key: 'compute',
    category: 'compute',
    name: '虚拟机 Compute',
    aws: 'Amazon EC2',
    oci: 'Compute Instance',
    azure: 'Virtual Machines',
    gcp: 'Compute Engine',
    local: 'KubeVirt VirtualMachine',
    osi: [7],
    definition: '按需创建的虚拟服务器。',
    useCases: ['传统应用', '需要完整操作系统的工作负载'],
    providerDiff: '实例规格、镜像体系、元数据服务各不相同。',
    localImpl: 'KubeVirt 在 Kubernetes 中以 Pod 方式运行 QEMU/KVM 虚拟机，可接入 Kube-OVN 子网并固定 IP。需要 /dev/kvm（嵌套虚拟化）。',
    gaps: ['可选模块，默认不安装', '没有实例元数据服务兼容 API'],
    steps: ['检查 /dev/kvm', '安装 KubeVirt operator', '创建 VirtualMachine 并接入子网'],
    example: {
      lang: 'yaml',
      code: `apiVersion: kubevirt.io/v1
kind: VirtualMachine
metadata:
  name: cl-aws-web-vm
  namespace: cl-aws-public-1a
spec:
  runStrategy: Halted
  template:
    spec:
      domain:
        devices: {}
        resources:
          requests:
            memory: 512Mi`,
    },
    docs: [
      { title: 'Amazon EC2', url: 'https://docs.aws.amazon.com/ec2/' },
      { title: 'KubeVirt user guide', url: 'https://kubevirt.io/user-guide/' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'Apache-2.0',
  },
  {
    key: 'kubernetes',
    category: 'compute',
    name: '托管 Kubernetes',
    aws: 'Amazon EKS',
    oci: 'OKE',
    azure: 'AKS',
    gcp: 'GKE',
    local: 'kubeadm 单节点 / 多节点 Kubernetes + Kube-OVN CNI',
    osi: [3, 4, 7],
    definition: '容器编排平台：调度、服务发现、自愈与滚动更新。',
    useCases: ['微服务', '批处理 Worker', '监控平台'],
    providerDiff: '托管服务负责控制平面；各家 CNI（VPC CNI、Azure CNI 等）把 Pod 直接放入 VPC 地址。',
    localImpl: 'kubeadm 安装的专用实验集群（context 名以 cloudlab 开头），Kube-OVN 作为唯一 CNI。',
    gaps: ['控制平面由自己维护', '没有云负载均衡器集成'],
    steps: ['cloudlab doctor', 'cloudlab install --profile standard', 'kubectl get nodes'],
    example: { lang: 'bash', code: 'kubectl --context cloudlab get nodes -o wide\nkubectl --context cloudlab -n kube-system get pods -l app=kube-ovn-controller' },
    docs: [
      { title: 'Kubernetes docs', url: 'https://kubernetes.io/docs/home/' },
      { title: 'Amazon EKS', url: 'https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html' },
    ],
    availability: 'live-planned',
    phase: 2,
    license: 'Apache-2.0',
  },
  {
    key: 'object-storage',
    category: 'storage',
    name: '对象存储 Object Storage',
    aws: 'Amazon S3',
    oci: 'Object Storage',
    azure: 'Blob Storage',
    gcp: 'Cloud Storage',
    local: 'S3 兼容对象存储（MinIO / Garage / SeaweedFS，按许可证选择）',
    osi: [7],
    definition: '通过 HTTP API 存取对象（文件 + 元数据）的扁平存储。',
    useCases: ['静态网站', '备份', '日志归档'],
    providerDiff: 'S3 API 已成为事实标准；OCI 提供 S3 兼容端点；Azure Blob 使用自有 API。',
    localImpl: '部署 S3 兼容服务，用 aws-cli 或 mc 访问。仅部分 S3 API 兼容。',
    gaps: ['MinIO 社区版为 AGPL-3.0 且分发方式近年有变化，安装前须确认当前许可证与镜像来源', '无跨区域复制、生命周期等完整功能'],
    steps: ['部署对象存储', '创建 bucket', '上传/下载对象'],
    example: { lang: 'bash', code: 'aws --endpoint-url http://127.0.0.1:9000 s3 mb s3://cloudlab-demo\naws --endpoint-url http://127.0.0.1:9000 s3 cp README.md s3://cloudlab-demo/' },
    docs: [
      { title: 'Amazon S3', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html' },
      { title: 'MinIO', url: 'https://min.io/docs/minio/kubernetes/upstream/' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'AGPL-3.0 (MinIO) / AGPL-3.0 (Garage) / Apache-2.0 (SeaweedFS)',
  },
  {
    key: 'serverless',
    category: 'compute',
    name: 'Serverless Functions',
    aws: 'AWS Lambda',
    oci: 'OCI Functions',
    azure: 'Azure Functions',
    gcp: 'Cloud Run functions',
    local: 'Knative Serving',
    osi: [7],
    definition: '事件触发、按需扩缩（可缩到零）的函数/容器运行平台。',
    useCases: ['定时任务', 'Webhook', '事件处理'],
    providerDiff: 'Lambda 按函数运行时；OCI Functions 基于 Fn Project；Cloud Run 基于容器 (Knative API)。',
    localImpl: 'Knative Serving 运行容器化函数，支持缩容到零。',
    gaps: ['冷启动、并发模型与 Lambda 不同', '需要额外的 Ingress (Kourier)'],
    steps: ['安装 Knative Serving', '部署 ksvc', '观察缩容到零'],
    example: {
      lang: 'yaml',
      code: `apiVersion: serving.knative.dev/v1
kind: Service
metadata:
  name: device-poller
  namespace: cl-serverless
spec:
  template:
    spec:
      containers:
      - image: ghcr.io/knative/helloworld-go:latest`,
    },
    docs: [
      { title: 'AWS Lambda', url: 'https://docs.aws.amazon.com/lambda/latest/dg/welcome.html' },
      { title: 'Knative', url: 'https://knative.dev/docs/' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'Apache-2.0',
  },
  {
    key: 'api-gateway',
    category: 'integration',
    name: 'API Gateway',
    aws: 'Amazon API Gateway',
    oci: 'API Gateway',
    azure: 'API Management',
    gcp: 'API Gateway / Apigee',
    local: 'Apache APISIX',
    osi: [7],
    definition: 'API 统一入口：路由、认证、限流、日志。',
    useCases: ['对外暴露 Serverless', '统一认证', '限流'],
    providerDiff: '托管程度、计费方式和插件体系不同。',
    localImpl: 'APISIX + etcd，以 Route/Upstream/Plugin 配置。',
    gaps: ['配置模型不兼容 AWS API Gateway'],
    steps: ['部署 APISIX', '创建 Route', '测试 403 与 502 场景'],
    example: { lang: 'bash', code: "curl -s http://127.0.0.1:9180/apisix/admin/routes/1 -X PUT -H \"X-API-KEY: $APISIX_ADMIN_KEY\" -d '{\"uri\":\"/devices/*\",\"upstream\":{\"type\":\"roundrobin\",\"nodes\":{\"device-api.cl-app:8080\":1}}}'" },
    docs: [
      { title: 'Amazon API Gateway', url: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html' },
      { title: 'Apache APISIX', url: 'https://apisix.apache.org/docs/' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'Apache-2.0',
  },
  {
    key: 'database',
    category: 'database',
    name: '关系型数据库 / NoSQL',
    aws: 'Amazon RDS, DynamoDB',
    oci: 'Autonomous Database, NoSQL',
    azure: 'Azure Database for PostgreSQL, Cosmos DB',
    gcp: 'Cloud SQL, Firestore',
    local: 'PostgreSQL（教学对应）、DynamoDB Local',
    osi: [7],
    definition: '托管数据库服务提供备份、高可用与补丁管理。',
    useCases: ['监控数据存储', '设备清单'],
    providerDiff: 'Autonomous Database 自治调优；RDS 是托管引擎；DynamoDB 为键值/文档。',
    localImpl: 'PostgreSQL StatefulSet 放入 database 子网；DynamoDB Local 用于本地开发测试。',
    gaps: ['无托管备份、多 AZ、自动补丁', 'DynamoDB Local 使用 AWS 自有许可（非开源），仅用于开发测试'],
    steps: ['部署 PostgreSQL', '用安全组只允许应用层访问', '模拟连接超时故障'],
    example: { lang: 'bash', code: 'kubectl --context cloudlab -n cl-aws-database-1a exec -it postgres-0 -- psql -U cloudlab -c "\\l"' },
    docs: [
      { title: 'Amazon RDS', url: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Welcome.html' },
      { title: 'PostgreSQL', url: 'https://www.postgresql.org/docs/' },
      { title: 'DynamoDB Local', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.html' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'PostgreSQL License; DynamoDB Local: AWS license (not OSS)',
  },
  {
    key: 'iam',
    category: 'security',
    name: '身份与访问管理 IAM',
    aws: 'AWS IAM',
    oci: 'OCI IAM (Policies)',
    azure: 'Microsoft Entra ID + Azure RBAC',
    gcp: 'Cloud IAM',
    local: 'Kubernetes RBAC + ServiceAccount、Keycloak (OIDC)',
    osi: [7],
    definition: '控制“谁可以对什么资源做什么操作”。',
    useCases: ['最小权限', '工作负载身份', '单点登录'],
    providerDiff: 'AWS 基于 JSON Policy；OCI 使用策略语句；Azure 使用角色分配；GCP 绑定到资源层级。',
    localImpl: 'Kubernetes Role/RoleBinding 控制 API 权限；Keycloak 提供 OIDC 身份。',
    gaps: ['语义与云 IAM 不同，只用于理解最小权限原则'],
    steps: ['创建 ServiceAccount', '绑定只读 Role', '用 kubectl auth can-i 验证'],
    example: {
      lang: 'yaml',
      code: `apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: poller-read
  namespace: cl-monitoring
rules:
- apiGroups: [""]
  resources: ["configmaps"]
  verbs: ["get", "list"]`,
    },
    docs: [
      { title: 'AWS IAM', url: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html' },
      { title: 'Kubernetes RBAC', url: 'https://kubernetes.io/docs/reference/access-authn-authz/rbac/' },
      { title: 'Keycloak', url: 'https://www.keycloak.org/documentation' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'Apache-2.0',
  },
  {
    key: 'monitoring',
    category: 'observability',
    name: '监控 Monitoring / Dashboard',
    aws: 'Amazon CloudWatch',
    oci: 'OCI Monitoring',
    azure: 'Azure Monitor',
    gcp: 'Cloud Monitoring',
    local: 'Prometheus + Grafana + OpenTelemetry',
    osi: [7],
    definition: '采集指标、日志与链路，提供告警和可视化。',
    useCases: ['设备可用性监控', '容量规划', '告警'],
    providerDiff: '托管指标与日志服务的查询语言与保留策略不同。',
    localImpl: 'Prometheus 抓取 Kube-OVN 与应用指标，Grafana 展示。Grafana 为 AGPL-3.0。',
    gaps: ['数据保留与高可用需自行设计'],
    steps: ['安装 kube-prometheus-stack（按需）', '抓取 kube-ovn-monitor', '创建告警规则'],
    example: { lang: 'yaml', code: `groups:\n- name: cloudlab\n  rules:\n  - alert: DeviceDown\n    expr: probe_success == 0\n    for: 5m` },
    docs: [
      { title: 'CloudWatch', url: 'https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/WhatIsCloudWatch.html' },
      { title: 'Prometheus', url: 'https://prometheus.io/docs/' },
      { title: 'Grafana', url: 'https://grafana.com/docs/grafana/latest/' },
    ],
    availability: 'live-planned',
    phase: 4,
    license: 'Apache-2.0 (Prometheus), AGPL-3.0 (Grafana)',
  },
  {
    key: 'dns',
    category: 'network',
    name: 'DNS',
    aws: 'Route 53',
    oci: 'OCI DNS',
    azure: 'Azure DNS / Private DNS',
    gcp: 'Cloud DNS',
    local: 'CoreDNS',
    osi: [7],
    definition: '把名称解析为 IP 地址的分布式数据库。',
    useCases: ['服务发现', '私有域名', '故障切换'],
    providerDiff: 'Route 53 有健康检查与路由策略；私有 DNS 区域的关联方式各不同。',
    localImpl: 'Kubernetes 集群内 CoreDNS；自定义 Corefile 模拟私有区域。',
    gaps: ['无全球 Anycast 与健康检查路由'],
    steps: ['nslookup kubernetes.default', '修改 Corefile 添加 hosts 插件', '模拟 DNS 解析失败'],
    example: { lang: 'bash', code: 'kubectl --context cloudlab run dns-test --rm -it --image=busybox:1.36 --restart=Never -- nslookup kubernetes.default' },
    docs: [
      { title: 'Route 53', url: 'https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html' },
      { title: 'CoreDNS manual', url: 'https://coredns.io/manual/toc/' },
    ],
    availability: 'browser',
    phase: 2,
    license: 'Apache-2.0',
  },
  {
    key: 'load-balancer',
    category: 'network',
    name: '负载均衡 Load Balancer',
    aws: 'ELB (ALB / NLB)',
    oci: 'Load Balancer / Network Load Balancer',
    azure: 'Load Balancer / Application Gateway',
    gcp: 'Cloud Load Balancing',
    local: 'Kubernetes Service、Kube-OVN 内置 LB (OVN load_balancer)',
    osi: [4, 7],
    definition: '把流量分发到多个健康的后端。',
    useCases: ['Web 层水平扩展', '健康检查与故障剔除'],
    providerDiff: 'L4 (NLB) 与 L7 (ALB) 分别实现；GCP 全球负载均衡基于 Anycast。',
    localImpl: 'Service (ClusterIP/NodePort) 由 Kube-OVN 以 OVN 负载均衡器实现；L7 可用 Ingress/APISIX。',
    gaps: ['无公网 Anycast，LoadBalancer 类型需 MetalLB 等组件'],
    steps: ['创建 Deployment (3 副本)', '创建 Service', '删除一个 Pod 观察 Endpoints'],
    example: { lang: 'yaml', code: `apiVersion: v1\nkind: Service\nmetadata:\n  name: web\nspec:\n  selector:\n    app: web\n  ports:\n  - port: 80\n    targetPort: 8080` },
    docs: [
      { title: 'Elastic Load Balancing', url: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html' },
      { title: 'Kubernetes Service', url: 'https://kubernetes.io/docs/concepts/services-networking/service/' },
    ],
    availability: 'browser',
    phase: 2,
  },
  {
    key: 'audit',
    category: 'security',
    name: '审计日志 Audit',
    aws: 'AWS CloudTrail',
    oci: 'OCI Audit',
    azure: 'Activity Log',
    gcp: 'Cloud Audit Logs',
    local: 'Kubernetes Audit Logs + CloudLab 后端审计日志',
    osi: [7],
    definition: '记录谁在何时对哪个资源调用了什么 API。',
    useCases: ['安全调查', '合规', '变更追踪'],
    providerDiff: '保留期、事件格式与投递目标不同。',
    localImpl: 'kube-apiserver --audit-policy-file；CloudLab 后端把每次真实资源变更写入本地审计日志。',
    gaps: ['单节点上的日志没有防篡改存储'],
    steps: ['配置 audit policy', '执行变更', '查看审计事件'],
    example: { lang: 'yaml', code: `apiVersion: audit.k8s.io/v1\nkind: Policy\nrules:\n- level: Metadata\n  resources:\n  - group: kubeovn.io` },
    docs: [
      { title: 'CloudTrail', url: 'https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-user-guide.html' },
      { title: 'Kubernetes auditing', url: 'https://kubernetes.io/docs/tasks/debug/debug-cluster/audit/' },
    ],
    availability: 'live-planned',
    phase: 2,
  },
  {
    key: 'events',
    category: 'integration',
    name: '事件总线 / 调度 EventBridge',
    aws: 'Amazon EventBridge (Scheduler)',
    oci: 'OCI Events / Resource Scheduler',
    azure: 'Event Grid',
    gcp: 'Eventarc / Cloud Scheduler',
    local: 'Kubernetes CronJob、Knative Eventing',
    osi: [7],
    definition: '基于规则把事件路由到目标，或按时间计划触发任务。',
    useCases: ['每 5 分钟轮询设备', '告警事件分发'],
    providerDiff: '事件格式 (CloudEvents 支持程度) 与目标类型不同。',
    localImpl: 'CronJob 实现定时触发；Knative Eventing (Broker/Trigger) 实现事件路由。',
    gaps: ['没有 SaaS 事件源集成'],
    steps: ['创建 CronJob (*/5 * * * *)', '观察 Job 历史', '模拟失败重试'],
    example: { lang: 'yaml', code: `apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: device-poll\nspec:\n  schedule: "*/5 * * * *"\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          restartPolicy: OnFailure\n          containers:\n          - name: poll\n            image: busybox:1.36\n            command: ["sh", "-c", "date"]` },
    docs: [
      { title: 'Amazon EventBridge', url: 'https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-what-is.html' },
      { title: 'Knative Eventing', url: 'https://knative.dev/docs/eventing/' },
      { title: 'Kubernetes CronJob', url: 'https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/' },
    ],
    availability: 'live-planned',
    phase: 4,
  },
];

/** Console menu entries that are service pages (Phase 4 live labs). */
export const CONSOLE_SERVICE_KEYS: Record<string, string> = {
  kubernetes: 'kubernetes',
  serverless: 'serverless',
  apiGateway: 'api-gateway',
  objectStorage: 'object-storage',
  database: 'database',
  iam: 'iam',
  monitoring: 'monitoring',
};
