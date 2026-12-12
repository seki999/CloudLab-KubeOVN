export interface OsiLayer {
  n: number;
  name: string;
  nameEn: string;
  nameJa: string;
  pdu: string;
  header: string;
  topics: string[];
  principle: string;
  cloud: { item: string; note: string }[];
  lessons: number[];
  labSteps: string[];
  troubleshooting: { cmd: string; purpose: string }[];
}

export const OSI_NOTE =
  'OSI 七层是教学视角的分层模型。真实协议常常横跨多层：例如 TLS 位于 L4 与 L7 之间、BGP 是运行在 TCP 179 上的 L7 应用却用于传递 L3 路由、VXLAN/Geneve 把 L2 帧封装在 L4 UDP 中、云负载均衡器同时具有 L4 与 L7 形态。';

export const OSI_LAYERS: OsiLayer[] = [
  {
    n: 7, name: '应用层', nameEn: 'Application', nameJa: 'アプリケーション層', pdu: 'Data', header: 'HTTP / DNS / SNMP',
    topics: ['HTTP', 'REST API', 'DNS', 'API Gateway', 'Ingress', 'SNMP', 'Syslog', 'WebSocket', 'Serverless'],
    principle: '面向用户和应用的协议。云中的 API Gateway、Ingress、Serverless 触发器都在这一层根据 URL、Header、方法做决策。',
    cloud: [
      { item: 'API Gateway / APISIX', note: '按路径与认证信息路由' },
      { item: 'Route 53 / CoreDNS', note: '名称解析' },
      { item: 'ALB / Ingress', note: 'L7 负载均衡' },
    ],
    lessons: [22, 25, 27],
    labSteps: ['curl -v 观察 HTTP 状态码', 'nslookup 观察 DNS 解析', 'snmpget 查询设备 sysUpTime'],
    troubleshooting: [
      { cmd: 'curl -sv http://<svc>:8080/healthz', purpose: '检查 HTTP 响应码与 Header' },
      { cmd: 'nslookup <name> <dns-server>', purpose: '确认 DNS 解析' },
      { cmd: 'kubectl logs deploy/<name>', purpose: '查看应用错误日志' },
    ],
  },
  {
    n: 6, name: '表示层', nameEn: 'Presentation', nameJa: 'プレゼンテーション層', pdu: 'Data', header: 'TLS record / JSON',
    topics: ['TLS', 'HTTPS', 'Certificate', 'Encryption', 'Serialization', 'Encoding'],
    principle: '负责数据格式、编码与加密。TLS 证书过期、证书链不完整、SNI 不匹配是最常见的问题。',
    cloud: [
      { item: 'ACM / Certificate Service', note: '证书签发与轮换' },
      { item: 'KMS', note: '密钥管理' },
    ],
    lessons: [22, 24],
    labSteps: ['openssl s_client -connect host:443 -servername host', '检查证书有效期'],
    troubleshooting: [
      { cmd: 'openssl s_client -connect <host>:443 -servername <host> </dev/null | openssl x509 -noout -dates', purpose: '查看证书有效期' },
      { cmd: 'curl -v https://<host>', purpose: '观察 TLS 握手错误' },
    ],
  },
  {
    n: 5, name: '会话层', nameEn: 'Session', nameJa: 'セッション層', pdu: 'Data', header: '—',
    topics: ['Session', 'Connection Management', 'Keepalive', 'Session Persistence'],
    principle: '管理会话的建立、保持和结束。在云中体现为负载均衡的会话保持 (sticky session)、空闲超时与 keepalive。',
    cloud: [
      { item: 'ELB idle timeout', note: '长连接被中途断开的常见原因' },
      { item: 'Session affinity', note: 'Service.spec.sessionAffinity: ClientIP' },
    ],
    lessons: [18, 24],
    labSteps: ['为 Service 设置 sessionAffinity: ClientIP', '多次请求观察后端是否固定'],
    troubleshooting: [{ cmd: 'ss -tanpo', purpose: '查看连接状态与 keepalive 计时器' }],
  },
  {
    n: 4, name: '传输层', nameEn: 'Transport', nameJa: 'トランスポート層', pdu: 'Segment / Datagram', header: 'TCP / UDP',
    topics: ['TCP', 'UDP', 'Port', 'TCP Handshake', 'TCP Ping', 'Load Balancer', 'Network Firewall'],
    principle: '端口与可靠传输。Security Group / NACL 根据协议与端口过滤；TCP 三次握手失败表现为超时（被丢弃）或 RST（端口关闭）。',
    cloud: [
      { item: 'Security Group / NSG', note: '有状态 L3/L4 过滤' },
      { item: 'Network ACL', note: '无状态 L3/L4 过滤，需要放行临时端口' },
      { item: 'NLB / Service', note: 'L4 负载均衡' },
    ],
    lessons: [10, 11, 21, 22],
    labSteps: ['nc -vz host 5432 测试 TCP 端口', '在 Packet Journey 中比较 SG_INGRESS_DENY 与 PORT_CLOSED'],
    troubleshooting: [
      { cmd: 'nc -vz -w 3 <ip> <port>', purpose: 'TCP Ping：区分超时与拒绝' },
      { cmd: 'tcpdump -ni any tcp port <port>', purpose: '查看 SYN / SYN-ACK / RST' },
    ],
  },
  {
    n: 3, name: '网络层', nameEn: 'Network', nameJa: 'ネットワーク層', pdu: 'Packet', header: 'IPv4',
    topics: ['IPv4', 'CIDR', 'Subnet', 'Routing', 'VPC', 'VCN', 'NAT', 'ICMP', 'BGP', 'OSPF', 'DRG', 'VGW', 'Transit Gateway'],
    principle: 'IP 寻址与路由。路由器按最长前缀匹配选择下一跳；NAT 改写地址；BGP 在路由器之间交换可达性信息。',
    cloud: [
      { item: 'VPC / VCN / VNet', note: '私有地址空间' },
      { item: 'Route Table', note: '最长前缀匹配' },
      { item: 'NAT Gateway / IGW', note: 'SNAT / 1:1 NAT' },
      { item: 'TGW / DRG / DX', note: '中转与混合云路由 (BGP)' },
    ],
    lessons: [6, 7, 8, 9, 12, 16, 17, 18, 19, 20],
    labSteps: ['ip route get <dst> 观察选中的路由', 'traceroute 观察每一跳', 'vtysh -c "show ip bgp"'],
    troubleshooting: [
      { cmd: 'ip route get <dst-ip>', purpose: '确认内核选中的路由' },
      { cmd: 'traceroute -n <dst-ip>', purpose: '定位在哪一跳丢包' },
      { cmd: 'kubectl ko exec nbctl -- lr-route-list <vpc>', purpose: '查看 OVN 逻辑路由器路由' },
    ],
  },
  {
    n: 2, name: '数据链路层', nameEn: 'Data Link', nameJa: 'データリンク層', pdu: 'Frame', header: 'Ethernet',
    topics: ['MAC', 'Ethernet', 'VLAN', 'Bridge', 'Open vSwitch', 'VXLAN', 'Geneve'],
    principle: '同一广播域内按 MAC 转发。Kube-OVN 用 OVS 实现逻辑交换机，节点之间用 Geneve 隧道封装二层帧（Geneve 头增加约 50+ 字节开销，影响 MTU）。',
    cloud: [
      { item: 'Subnet (广播域)', note: '云厂商通常屏蔽了真实二层' },
      { item: 'Geneve / VXLAN', note: 'Overlay 封装' },
    ],
    lessons: [2, 5, 15],
    labSteps: ['kubectl ko exec vsctl --node <node> -- show', 'ip -d link show genev_sys_6081'],
    troubleshooting: [
      { cmd: 'kubectl ko trace pod/<pod> -n <ns> --target <dst-ip> --protocol icmp', purpose: 'OVN 逻辑流水线追踪' },
      { cmd: 'ip neigh', purpose: '查看 ARP 表' },
    ],
  },
  {
    n: 1, name: '物理层', nameEn: 'Physical', nameJa: '物理層', pdu: 'Bit', header: '—',
    topics: ['网络接口', '虚拟网卡', '物理链路', '专线概念', '链路冗余'],
    principle: '比特在介质上的传输。在虚拟化实验中对应 veth、tap、虚拟交换机端口；云专线的物理层由运营商与云厂商的交叉连接组成。',
    cloud: [
      { item: 'Direct Connect / FastConnect 端口', note: '1G/10G/100G 物理端口与 LOA' },
      { item: '双线路冗余', note: '不同设施、不同运营商' },
    ],
    lessons: [2, 19, 20],
    labSteps: ['ip link set <if> down 模拟断线', 'ethtool <if> 查看速率（物理网卡）'],
    troubleshooting: [{ cmd: 'ip -s link show <if>', purpose: '查看接口状态与错误计数' }],
  },
];
