/**
 * Network Troubleshooting Center scenarios.
 *
 * kind 'sim'   — the fault is injected into a simulated topology; the learner must fix
 *                the configuration and the packet engine judges the result.
 * kind 'diag'  — Kubernetes / application-level faults. The browser cannot run a
 *                cluster, so the learner reads ILLUSTRATIVE command output (clearly
 *                labelled as sample output, not live data) and identifies the root cause.
 *                The same scenario has an executable fault-injection manifest for the
 *                LIVE LAB in scenarios/troubleshooting/ (Phase 3/5).
 */
import { multiCloudPreset, simulatePacket, validateTopology } from '@cloudlab/network-simulator';
import type { AppProtocol, Topology } from '@cloudlab/network-simulator';

export interface Probe {
  src: string; // instance id or public IP
  dst: string;
  protocol: AppProtocol;
  port?: number;
  size?: number;
  /** when set, a successful probe must also traverse this resource id */
  via?: string;
  expect: 'success' | 'blocked';
}

interface Base {
  id: string;
  title: string;
  category: 'L2/L3' | 'L4 security' | 'Routing/BGP' | 'Gateway/NAT' | 'Kubernetes' | 'Application' | 'IaC';
  symptom: string;
  task: string;
  cause: string;
  commands: { cmd: string; purpose: string }[];
  hints: string[];
  fix: string;
  summary: string;
}

export interface SimScenario extends Base {
  kind: 'sim';
  inject: (t: Topology) => void;
  probes: Probe[];
  /** extra static condition, e.g. "no validation errors" */
  requireValid?: boolean;
}

export interface DiagScenario extends Base {
  kind: 'diag';
  sampleOutput: string;
  options: string[];
  answer: number;
}

export type Scenario = SimScenario | DiagScenario;

export function buildScenarioTopology(s: SimScenario): Topology {
  const t = multiCloudPreset();
  t.name = `troubleshoot-${s.id}`;
  s.inject(t);
  return t;
}

export function judgeScenario(s: SimScenario, t: Topology): { pass: boolean; details: string[] } {
  const details: string[] = [];
  let pass = true;
  for (const p of s.probes) {
    const isInst = t.instances.some((i) => i.id === p.src);
    const common = { dstIp: p.dst, protocol: p.protocol, dstPort: p.port, size: p.size };
    const res = simulatePacket(t, isInst ? { srcInstanceId: p.src, ...common } : { srcIp: p.src, ...common });
    const viaOk = !p.via || res.path.includes(p.via);
    const ok = p.expect === 'success' ? res.success && viaOk : !res.success;
    if (!ok) pass = false;
    details.push(`${ok ? '✔' : '✘'} ${p.src} → ${p.dst} ${p.protocol}${p.port ? `/${p.port}` : ''}: expected ${p.expect}, got ${res.success ? 'success' : `${res.dropCode}`}${p.via ? ` (via ${p.via}: ${viaOk ? 'yes' : 'no'})` : ''}`);
  }
  if (s.requireValid) {
    const errs = validateTopology(t).filter((i) => i.severity === 'error');
    if (errs.length) {
      pass = false;
      details.push(`✘ validation errors: ${errs.map((e) => e.code).join(', ')}`);
    } else details.push('✔ no validation errors');
  }
  return { pass, details };
}

const route = (t: Topology, rt: string) => t.routeTables.find((r) => r.id === rt)!;
const gw = (t: Topology, id: string) => t.gateways.find((g) => g.id === id)!;
const sg = (t: Topology, id: string) => t.securityGroups.find((g) => g.id === id)!;

const SAMPLE = '【示例输出 SAMPLE OUTPUT — 教学用固定文本，不是实时集群数据】\n';

export const SCENARIOS: Scenario[] = [
  {
    kind: 'sim', id: 'cidr-conflict', title: 'CIDR 冲突', category: 'L2/L3',
    symptom: '新接入的 Azure VNet 与 AWS VPC 无法互通，TGW 路由看起来正确。',
    task: '找出地址规划问题并修复，使 aws-app-1 可以访问 azure-app-1:8080。',
    cause: 'Azure VNet 被错误地规划为 10.10.0.0/16，与 AWS VPC 重叠；回程流量被 Azure 自己的 local 路由吸收。',
    commands: [{ cmd: 'Overview → 配置校验 (CIDR_CONFLICT)', purpose: '静态校验' }, { cmd: 'ip route get 10.10.2.10', purpose: '真实环境确认本地路由优先' }],
    hints: ['看看 Overview 中的配置校验告警', 'local 路由永远比 TGW 学到的路由优先', '把 Azure VNet、子网和实例改回 10.30.x.x'],
    fix: '将 azure-tokyo-vnet 改回 10.30.0.0/16，子网 10.30.2.0/24，实例 10.30.2.10。',
    summary: '互联之前必须统一 IPAM，重叠的 CIDR 只能通过重新编址或 NAT 解决。',
    inject: (t) => {
      t.vpcs.find((v) => v.id === 'vpc-azure')!.cidr = '10.10.0.0/16';
      t.subnets.find((s) => s.id === 'sn-azure-app')!.cidr = '10.10.2.0/24';
      t.instances.find((i) => i.id === 'i-azure-app')!.ip = '10.10.2.20';
    },
    probes: [{ src: 'i-aws-app', dst: '10.30.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
    requireValid: true,
  },
  {
    kind: 'sim', id: 'subnet-misconfig', title: 'Subnet 配置错误', category: 'L2/L3',
    symptom: 'oci-app-1 无法被任何人访问，ping 显示 host unreachable。',
    task: '修复子网配置，使 aws-app-1 → oci-app-1 tcp/8080 恢复。',
    cause: 'oci-private 子网 CIDR 被改成 10.20.20.0/24，实例 IP 10.20.2.10 不再属于任何子网。',
    commands: [{ cmd: 'kubectl get subnet -o wide', purpose: '查看子网 CIDR' }, { cmd: 'kubectl get ip | grep 10.20.2.10', purpose: '确认 IP 分配' }],
    hints: ['查看校验告警 IP_OUTSIDE_SUBNET', '子网 CIDR 与实例地址必须一致'],
    fix: '把 oci-private 子网改回 10.20.2.0/24。',
    summary: '子网是 IPAM 与二层广播域的单位，地址不在子网内时 ARP 无法完成。',
    inject: (t) => { t.subnets.find((s) => s.id === 'sn-oci-private')!.cidr = '10.20.20.0/24'; },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
    requireValid: true,
  },
  {
    kind: 'sim', id: 'missing-route', title: 'Route Table 缺少路由', category: 'Routing/BGP',
    symptom: 'aws-app-1 访问 OCI 应用超时，而访问 Internet 正常。',
    task: '让 aws-app-1 → oci-app-1:8080 恢复。',
    cause: 'aws-private-rt 中通往 10.0.0.0/8 的 TGW 路由被删除，流量命中 0.0.0.0/0 → NAT 后被 IGW 以“私有目的地址”丢弃。',
    commands: [{ cmd: 'ip route get 10.20.2.10', purpose: '确认选中的下一跳' }, { cmd: 'traceroute -n 10.20.2.10', purpose: '观察流量走向' }],
    hints: ['Packet Journey 中看路由查找命中了哪条路由', '私有地址不能通过 IGW 出去'],
    fix: 'aws-private-rt 添加 10.0.0.0/8 → aws-tgw。',
    summary: '默认路由会“吸走”所有未匹配的流量，掩盖缺失的具体路由。',
    inject: (t) => { const r = route(t, 'rt-aws-private'); r.routes = r.routes.filter((x) => x.destination !== '10.0.0.0/8'); },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'wrong-default-route', title: '默认路由错误', category: 'Routing/BGP',
    symptom: '私有子网中的 aws-app-1 无法下载外部软件包。',
    task: '修复出网路径，aws-app-1 不得拥有公网 IP。',
    cause: 'aws-private-rt 的 0.0.0.0/0 被指向 IGW，但实例没有公网 IP，IGW 无法做 1:1 NAT。',
    commands: [{ cmd: 'curl -m 5 -I https://<external>', purpose: '测试出网' }],
    hints: ['私有子网出网需要 NAT Gateway', '观察 NO_PUBLIC_IP 丢弃原因'],
    fix: '把 0.0.0.0/0 的目标改为 aws-natgw-1a。',
    summary: 'IGW 只为拥有公网 IP 的实例做静态 NAT；私有实例必须经过 NAT Gateway。',
    inject: (t) => { const r = route(t, 'rt-aws-private').routes.find((x) => x.destination === '0.0.0.0/0')!; r.target = { type: 'gateway', id: 'igw-aws' }; },
    probes: [{ src: 'i-aws-app', dst: '192.0.2.200', protocol: 'https', expect: 'success' }],
  },
  {
    kind: 'sim', id: 'return-path', title: '返回路径缺失', category: 'Routing/BGP',
    symptom: 'tcpdump 在 OCI 侧能看到来自 AWS 的 SYN，但 AWS 侧永远收不到 SYN-ACK。',
    task: '修复回程路由。',
    cause: 'oci-private-rt 中 10.0.0.0/8 → DRG 的路由被删除，回包无路可走。',
    commands: [{ cmd: 'tcpdump -ni any host 10.10.2.10', purpose: '确认单向流量' }],
    hints: ['看 Packet Journey 的 Return path', '路由必须双向'],
    fix: 'oci-private-rt 添加 10.0.0.0/8 → oci-drg。',
    summary: '“单向通”几乎总是回程路由或无状态 ACL 的问题。',
    inject: (t) => { const r = route(t, 'rt-oci-private'); r.routes = r.routes.filter((x) => x.destination !== '10.0.0.0/8'); },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'sg-deny', title: 'Security Group 拒绝', category: 'L4 security',
    symptom: 'Internet 用户访问 Web 超时，服务器进程正常。',
    task: '恢复 HTTP 访问，但不要开放 SSH。',
    cause: 'aws-web-sg 的 tcp/80 规则被删除。',
    commands: [{ cmd: 'nc -vz 203.0.113.10 80', purpose: '超时 = 被过滤' }],
    hints: ['超时通常意味着被防火墙丢弃，而 refused 意味着端口关闭'],
    fix: 'aws-web-sg 添加 tcp 80 from 0.0.0.0/0。',
    summary: 'SG 隐式拒绝：没有匹配规则即丢弃（客户端看到超时）。',
    inject: (t) => { const g = sg(t, 'sg-aws-web'); g.ingress = g.ingress.filter((r) => r.fromPort !== 80); },
    probes: [
      { src: '192.0.2.50', dst: '203.0.113.10', protocol: 'http', expect: 'success' },
      { src: '192.0.2.50', dst: '203.0.113.10', protocol: 'tcp', port: 22, expect: 'blocked' },
    ],
  },
  {
    kind: 'sim', id: 'acl-deny', title: 'ACL 拒绝', category: 'L4 security',
    symptom: '应用连接数据库偶尔正常、大部分时间超时（客户端源端口随机）。',
    task: '修复数据库子网 ACL。',
    cause: 'ACL 出站只放行了 1024-30000，而客户端临时端口为 49152 起。',
    commands: [{ cmd: 'cat /proc/sys/net/ipv4/ip_local_port_range', purpose: '查看临时端口范围' }],
    hints: ['ACL 无状态，返回流量需要显式放行', '默认源端口 49152'],
    fix: '把 aws-database-nacl 出站规则改为 tcp 1024-65535。',
    summary: '无状态 ACL 必须覆盖客户端完整的临时端口范围。',
    inject: (t) => { const a = t.networkAcls.find((x) => x.id === 'acl-aws-db')!; a.egress[0].toPort = 30000; },
    probes: [{ src: 'i-aws-app', dst: '10.10.3.10', protocol: 'tcp', port: 5432, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'port-closed', title: 'TCP 端口未开放', category: 'L4 security',
    symptom: 'curl 立即返回 Connection refused。',
    task: '判断问题出在哪里并修复：服务实际监听在 8081。',
    cause: '安全组放行 8080，但 oci-app-1 进程改为监听 8081；refused 表明包已到达主机但没有进程监听。',
    commands: [{ cmd: 'ss -lntp', purpose: '查看监听端口' }],
    hints: ['refused 与 timeout 的区别', '修改实例的监听端口或安全组+调用方端口'],
    fix: '把 oci-app-1 的监听端口改回 tcp/8080。',
    summary: 'Connection refused = TCP RST：网络通，端口没有进程。',
    inject: (t) => { t.instances.find((i) => i.id === 'i-oci-app')!.listeners = [{ protocol: 'tcp', port: 8081 }]; },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'nat-misconfig', title: 'NAT 配置错误', category: 'Gateway/NAT',
    symptom: '所有私有子网都无法访问 Internet。',
    task: '修复 NAT Gateway。',
    cause: 'NAT Gateway 被放在私有子网中，其所在子网的默认路由又指回 NAT 自己（路由环路）。',
    commands: [{ cmd: 'traceroute -n 192.0.2.200', purpose: '观察 TTL 耗尽' }],
    hints: ['NAT Gateway 应放在哪种子网？', '观察 TTL_EXCEEDED'],
    fix: '把 aws-natgw-1a 的 subnetId 改回 aws-public-1a。',
    summary: 'NAT Gateway 必须位于有 IGW 默认路由的 Public Subnet。',
    inject: (t) => { gw(t, 'nat-aws').subnetId = 'sn-aws-private'; },
    probes: [{ src: 'i-aws-app', dst: '192.0.2.200', protocol: 'https', expect: 'success' }],
  },
  {
    kind: 'sim', id: 'bgp-neighbor-down', title: 'BGP Neighbor 未建立', category: 'Routing/BGP',
    symptom: '跨云流量全部中断，show ip bgp summary 中两个邻居均为 Active。',
    task: '恢复至少一条专线。',
    cause: '两条虚拟专线 (dx-tokyo、dx-osaka) 的 BGP 会话均为 down。',
    commands: [{ cmd: "vtysh -c 'show ip bgp summary'", purpose: '查看邻居状态' }],
    hints: ['在 Gateways 页面查看网关状态'],
    fix: '把 dx-tokyo-primary 或 dx-osaka-backup 的状态恢复为 up。',
    summary: 'BGP 会话断开会撤销路由；没有备用路径时流量中断。',
    inject: (t) => { gw(t, 'dx-tokyo').state = 'down'; gw(t, 'dx-osaka').state = 'down'; },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'icmp', expect: 'success' }],
  },
  {
    kind: 'sim', id: 'bgp-not-advertised', title: 'BGP 路由未发布', category: 'Routing/BGP',
    symptom: 'BGP 会话 Established，但 AWS 侧收不到 OCI 的路由。',
    task: '让 OCI 前缀重新出现在 TGW 路由表中。',
    cause: 'TGW 上通过 dx-tokyo/dx-osaka 学到的 10.20.0.0/16 路由不存在（对端未 network/redistribute）。',
    commands: [{ cmd: "vtysh -c 'show ip bgp neighbors <peer> received-routes'", purpose: '查看收到的路由' }],
    hints: ['查看 aws-tgw 路由表'],
    fix: '在 aws-tgw 中添加 10.20.0.0/16 → dx-tokyo (bgp, metric 10) 与 → dx-osaka (bgp, metric 20)。',
    summary: '会话 Established ≠ 路由已交换，需检查发布与过滤策略。',
    inject: (t) => { const g = gw(t, 'tgw-aws'); g.routes = g.routes!.filter((r) => r.destination !== '10.20.0.0/16'); },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'mtu-mismatch', title: 'MTU 不匹配', category: 'L2/L3',
    symptom: '到 Azure 的 ping 正常，但大文件传输卡住（小包通、大包不通）。',
    task: '修复 VPN 链路 MTU 问题（假设应用必须发送 1500 字节且 DF=1 的数据包）。',
    cause: 'VPN 隧道 MTU 1400 小于应用发送的 1500 字节，DF 置位导致丢弃，且 ICMP Fragmentation Needed 被过滤。',
    commands: [{ cmd: 'ping -M do -s 1472 10.30.2.10', purpose: '探测路径 MTU' }, { cmd: 'tracepath 10.30.2.10', purpose: '显示 pmtu' }],
    hints: ['在 Packet Journey 中把包大小设为 1500', '在真实环境通常用 MSS clamping 解决'],
    fix: '本实验中把 azure-vpn-gw 的 MTU 调整为 1500（真实环境：调整 MSS / 隧道 MTU）。',
    summary: '隧道封装会降低有效 MTU，PMTUD 依赖 ICMP。',
    inject: () => undefined,
    probes: [{ src: 'i-aws-app', dst: '10.30.2.10', protocol: 'icmp', size: 1500, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'gateway-failure', title: 'Gateway 故障', category: 'Gateway/NAT',
    symptom: 'Internet 用户无法访问任何 Web 服务器。',
    task: '定位故障设备。',
    cause: 'aws-igw 状态为 down。',
    commands: [{ cmd: 'kubectl get vpc-nat-gateway', purpose: '真实环境查看网关 Pod' }],
    hints: ['在拓扑中查看红色节点'],
    fix: '把 aws-igw 状态恢复为 up。',
    summary: '单点网关故障影响所有依赖它的流量，需要冗余设计。',
    inject: (t) => { gw(t, 'igw-aws').state = 'down'; },
    probes: [{ src: '192.0.2.50', dst: '203.0.113.10', protocol: 'http', expect: 'success' }],
  },
  {
    kind: 'sim', id: 'failover-failed', title: '主备线路切换失败', category: 'Routing/BGP',
    symptom: '东京线路维护期间跨云流量中断，大阪备线明明正常。',
    task: '让流量在东京线路故障时自动切换。',
    cause: 'TGW 使用指向东京线路的静态路由，下一跳故障时静态路由不会被撤销。',
    commands: [{ cmd: "vtysh -c 'show ip route 10.20.0.0/16'", purpose: '查看路由来源' }],
    hints: ['静态路由 vs BGP 路由', 'metric 决定主备'],
    fix: 'aws-tgw: 10.20.0.0/16 → dx-tokyo (bgp, 10) 与 → dx-osaka (bgp, 20)，删除静态路由。',
    summary: '自动故障切换依赖动态路由协议的撤销机制。',
    inject: (t) => {
      const g = gw(t, 'tgw-aws');
      g.routes = [...g.routes!.filter((r) => r.destination !== '10.20.0.0/16'), { id: 'st', destination: '10.20.0.0/16', target: { type: 'gateway', id: 'dx-tokyo' }, origin: 'static' }];
      gw(t, 'dx-tokyo').state = 'down';
    },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' }],
  },
  {
    kind: 'sim', id: 'packet-loss-latency', title: 'Packet Loss / 网络延迟', category: 'L2/L3',
    symptom: '跨云延迟突然升高。',
    task: '让 AWS → OCI 流量回到低延迟的东京主线路。',
    cause: '东京主线路被手动设为 down（维护未恢复），流量走大阪备线，延迟增加。',
    commands: [{ cmd: 'mtr -rwc 50 10.20.2.10', purpose: '真实环境测量逐跳丢包与延迟' }],
    hints: ['比较 Packet Journey 的 latency 估算值', '检查 dx-tokyo 状态'],
    fix: '恢复 dx-tokyo-primary 为 up。',
    summary: '在真实环境用 tc netem 注入延迟/丢包（仅在实验命名空间内）。',
    inject: (t) => { gw(t, 'dx-tokyo').state = 'down'; },
    probes: [{ src: 'i-aws-app', dst: '10.20.2.10', protocol: 'icmp', via: 'dx-tokyo', expect: 'success' }],
  },
  {
    kind: 'sim', id: 'sg-egress', title: '安全组出站规则缺失', category: 'L4 security',
    symptom: 'aws-app-1 无法连接任何目标，但其他实例正常。',
    task: '恢复 aws-app-1 的出站访问（至少数据库与 OCI 应用）。',
    cause: 'aws-app-sg 的出站规则被清空；Security Group 出站同样是隐式拒绝。',
    commands: [{ cmd: 'aws ec2 describe-security-groups（概念）/ kubectl get sg cl-aws-app-sg -o yaml', purpose: '查看出站规则' }],
    hints: ['Packet Journey 第二步就失败了', '出站规则也需要存在'],
    fix: 'aws-app-sg 添加出站规则 all → 0.0.0.0/0（或按需最小化）。',
    summary: '默认安全组允许全部出站；被修改后出站同样受控。',
    inject: (t) => { sg(t, 'sg-aws-app').egress = []; },
    probes: [
      { src: 'i-aws-app', dst: '10.10.3.10', protocol: 'tcp', port: 5432, expect: 'success' },
      { src: 'i-aws-app', dst: '10.20.2.10', protocol: 'tcp', port: 8080, expect: 'success' },
    ],
  },
  // ---------------------------------------------------------------- diag (K8s / app)
  {
    kind: 'diag', id: 'asn-misconfig', title: 'ASN 配置错误', category: 'Routing/BGP',
    symptom: 'FRR 邻居在 OpenSent/Active 之间反复切换，从未 Established。',
    task: '根据日志判断根因。',
    cause: '本端配置 neighbor ... remote-as 64601，而对端实际 ASN 为 64600，对端发送 NOTIFICATION Bad Peer AS。',
    commands: [{ cmd: "vtysh -c 'show bgp neighbors 169.254.10.2'", purpose: '查看 Last reset 原因' }, { cmd: 'journalctl -u frr | grep NOTIFICATION', purpose: '查看通知消息' }],
    hints: ['看 NOTIFICATION 的错误码 2/2'],
    fix: '把 remote-as 改为对端真实 ASN 64600。',
    summary: 'eBGP 两端必须互相配置对方正确的 ASN；OPEN 消息中的 ASN 不匹配会导致会话被拒绝。',
    sampleOutput: SAMPLE + `BGP neighbor is 169.254.10.2, remote AS 64601, local AS 64512, external link
  BGP state = Active
  Last reset 00:00:12, Notification received (OPEN Message Error/Bad Peer AS)
%NOTIFICATION: received from neighbor 169.254.10.2 2/2 (OPEN Message Error/Bad Peer AS) 2 bytes FB F8`,
    options: ['TCP 179 被防火墙拦截', 'remote-as 与对端实际 ASN 不一致', 'MD5 密码不匹配', '没有发布任何 network'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'dns-failure', title: 'DNS 解析失败', category: 'Application',
    symptom: 'Pod 内 curl http://device-api 报 Could not resolve host。',
    task: '根据输出判断根因。',
    cause: 'CoreDNS Pod 全部 CrashLoopBackOff（Corefile 中存在语法错误）。',
    commands: [{ cmd: 'kubectl -n kube-system get pods -l k8s-app=kube-dns', purpose: '查看 CoreDNS' }, { cmd: 'kubectl -n kube-system logs -l k8s-app=kube-dns', purpose: '查看日志' }],
    hints: ['先确认 DNS 服务本身是否健康'],
    fix: '修正 Corefile 后 kubectl -n kube-system rollout restart deploy/coredns。',
    summary: '服务名无法解析时先查 CoreDNS，再查 Service 是否存在、搜索域是否正确。',
    sampleOutput: SAMPLE + 'NAME                       READY   STATUS             RESTARTS\ncoredns-7c65d6cfc9-2xk8l   0/1     CrashLoopBackOff   6\n\n[ERROR] plugin/errors: Corefile:7 - Error during parsing: Unknown directive \'forwad\'',
    options: ['NetworkPolicy 阻断了 53 端口', 'CoreDNS 配置错误导致崩溃', 'Service device-api 不存在', '节点磁盘已满'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'tls-expired', title: 'TLS Certificate 过期', category: 'Application',
    symptom: 'HTTPS 访问 API 返回 certificate has expired。',
    task: '判断根因。',
    cause: '证书 notAfter 早于当前时间。',
    commands: [{ cmd: 'openssl s_client -connect api.lab.local:443 -servername api.lab.local | openssl x509 -noout -dates', purpose: '查看有效期' }],
    hints: ['看 notAfter'],
    fix: '重新签发证书并更新 Secret（cert-manager 可自动续期）。',
    summary: '证书过期属于 L6 问题，网络层完全正常。',
    sampleOutput: SAMPLE + 'notBefore=Jan  1 00:00:00 2025 GMT\nnotAfter=Jan  1 00:00:00 2026 GMT\nverify error:num=10:certificate has expired',
    options: ['证书过期', 'SNI 不匹配', 'TCP 443 未开放', 'DNS 指向错误地址'],
    answer: 0,
  },
  {
    kind: 'diag', id: 'apigw-403', title: 'API Gateway 返回 403', category: 'Application',
    symptom: '调用 /devices 返回 403 Forbidden。',
    task: '判断根因。',
    cause: '请求缺少 key-auth 插件要求的 apikey Header。',
    commands: [{ cmd: 'curl -i http://127.0.0.1:9080/devices', purpose: '查看响应' }],
    hints: ['403 是认证/授权，不是网络'],
    fix: '在请求中加入有效的 apikey，或检查 consumer 配置。',
    summary: '4xx 来自网关自身的策略；5xx 通常来自上游。',
    sampleOutput: SAMPLE + 'HTTP/1.1 401 Unauthorized\n{"message":"Missing API key in request"}\n--- with wrong key ---\nHTTP/1.1 403 Forbidden\n{"message":"Invalid API key in request"}',
    options: ['上游服务宕机', 'API Key 缺失或无效', '路由路径不匹配', 'TLS 证书错误'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'apigw-502', title: 'API Gateway 返回 502', category: 'Application',
    symptom: 'APISIX 返回 502 Bad Gateway。',
    task: '判断根因。',
    cause: 'Upstream 指向的 Service 没有就绪的 Endpoint（Pod 全部未 Ready）。',
    commands: [{ cmd: 'kubectl get endpointslices -l kubernetes.io/service-name=device-api', purpose: '查看后端' }],
    hints: ['502 表示网关连接上游失败'],
    fix: '修复后端 Pod 的 readinessProbe 或镜像问题。',
    summary: '502/504 先查上游健康与网络，再查网关配置。',
    sampleOutput: SAMPLE + '[error] connect() failed (111: Connection refused) while connecting to upstream, upstream: "http://10.10.2.15:8080/devices"\nNAME               ADDRESSTYPE   PORTS   ENDPOINTS\ndevice-api-x7k2p   IPv4          <unset> <unset>',
    options: ['客户端没有 API Key', '上游没有可用 Endpoint', '网关限流', 'DNS 解析失败'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'serverless-permission', title: 'Serverless 权限不足', category: 'Kubernetes',
    symptom: '设备轮询函数日志出现 forbidden 错误。',
    task: '判断根因。',
    cause: '函数使用的 ServiceAccount 没有读取 ConfigMap 的 Role 绑定。',
    commands: [{ cmd: 'kubectl auth can-i get configmaps --as=system:serviceaccount:cl-serverless:poller -n cl-monitoring', purpose: '验证权限' }],
    hints: ['看错误信息中的主体 (User)'],
    fix: '创建 Role + RoleBinding 授予 get/list configmaps。',
    summary: '工作负载身份 = ServiceAccount；最小权限需按需授权。',
    sampleOutput: SAMPLE + 'configmaps "device-inventory" is forbidden: User "system:serviceaccount:cl-serverless:poller" cannot get resource "configmaps" in API group "" in the namespace "cl-monitoring"\n$ kubectl auth can-i ... \nno',
    options: ['ConfigMap 不存在', 'ServiceAccount 缺少 RBAC 授权', 'NetworkPolicy 阻断 API Server', 'Token 过期'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'pod-pending', title: 'Pod Pending', category: 'Kubernetes',
    symptom: 'Worker Pod 长时间处于 Pending。',
    task: '判断根因。',
    cause: '资源请求超过节点可分配内存。',
    commands: [{ cmd: 'kubectl describe pod <pod>', purpose: '查看 Events' }],
    hints: ['看 Events 的 FailedScheduling'],
    fix: '降低 requests 或增加节点 / 切换 Full 配置。',
    summary: 'Pending = 未被调度：资源、污点、亲和性或 PVC。',
    sampleOutput: SAMPLE + 'Events:\n  Warning  FailedScheduling  0/1 nodes are available: 1 Insufficient memory. preemption: 0/1 nodes are available: 1 No preemption victims found.',
    options: ['镜像拉取失败', '节点内存不足以满足 requests', '容器启动命令错误', 'Service 没有 Endpoint'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'crashloop', title: 'CrashLoopBackOff', category: 'Kubernetes',
    symptom: '监控服务 Pod 不断重启。',
    task: '判断根因。',
    cause: '必需的环境变量 DB_HOST 未设置，进程启动即退出。',
    commands: [{ cmd: 'kubectl logs <pod> --previous', purpose: '查看上一次崩溃日志' }],
    hints: ['--previous 查看崩溃前日志'],
    fix: '在 Deployment 中从 ConfigMap/Secret 注入 DB_HOST。',
    summary: 'CrashLoopBackOff 是结果，原因在容器日志与退出码中。',
    sampleOutput: SAMPLE + 'panic: required env DB_HOST is empty\nLast State: Terminated  Reason: Error  Exit Code: 2',
    options: ['OOMKilled', '缺少配置导致进程退出', '镜像不存在', '节点 NotReady'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'imagepull', title: 'ImagePullBackOff', category: 'Kubernetes',
    symptom: '新版本部署后 Pod 卡在 ImagePullBackOff。',
    task: '判断根因。',
    cause: '镜像 tag 拼写错误。',
    commands: [{ cmd: 'kubectl describe pod <pod>', purpose: '查看拉取错误' }],
    hints: ['看 Failed to pull image 后面的错误'],
    fix: '修正镜像 tag，或配置 imagePullSecrets（私有仓库）。',
    summary: '区分 not found（名称/tag 错误）与 unauthorized（凭据问题）。',
    sampleOutput: SAMPLE + 'Failed to pull image "ghcr.io/example/device-monitor:v1.0.O": manifest unknown',
    options: ['仓库凭据错误', '镜像 tag 不存在', '节点磁盘满', 'DNS 失败'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'no-endpoint', title: 'Service Endpoint 不存在', category: 'Kubernetes',
    symptom: 'curl Service ClusterIP 立即失败。',
    task: '判断根因。',
    cause: 'Service selector 为 app=device-api，而 Pod 标签为 app=device-apis。',
    commands: [{ cmd: 'kubectl get endpointslices -l kubernetes.io/service-name=device-api', purpose: '查看 Endpoint' }, { cmd: 'kubectl get pods --show-labels', purpose: '对比标签' }],
    hints: ['对比 selector 与 Pod labels'],
    fix: '修正 selector 或 Pod 标签。',
    summary: 'Service 通过标签选择后端；没有匹配就没有 Endpoint。',
    sampleOutput: SAMPLE + 'Selector: app=device-api\nEndpoints: <none>\n---\nNAME              LABELS\ndevice-api-7d9f   app=device-apis,pod-template-hash=7d9f',
    options: ['Pod 未 Ready', 'Selector 与 Pod 标签不匹配', 'kube-proxy 故障', 'NetworkPolicy 拒绝'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'hpa-metrics', title: 'HPA 无法获取指标', category: 'Kubernetes',
    symptom: 'HPA TARGETS 显示 <unknown>/70%。',
    task: '判断根因。',
    cause: 'metrics-server 未安装（或 Deployment 未设置 CPU requests）。',
    commands: [{ cmd: 'kubectl describe hpa poller', purpose: '查看条件' }, { cmd: 'kubectl top pods', purpose: '确认指标 API' }],
    hints: ['HPA 依赖 metrics.k8s.io'],
    fix: '安装 metrics-server，并为容器设置 resources.requests.cpu。',
    summary: '基于 CPU 利用率的 HPA 需要指标 API 与 requests。',
    sampleOutput: SAMPLE + 'Warning  FailedGetResourceMetric  unable to get metrics for resource cpu: unable to fetch metrics from resource metrics API: the server could not find the requested resource (get pods.metrics.k8s.io)',
    options: ['metrics API 不可用', 'HPA 的 maxReplicas 太小', 'Pod 处于 Pending', 'RBAC 拒绝 kubectl'],
    answer: 0,
  },
  {
    kind: 'diag', id: 'tf-state', title: 'Terraform State 不一致', category: 'IaC',
    symptom: 'terraform plan 显示要重新创建一个已存在的 Subnet。',
    task: '判断根因。',
    cause: '有人用 kubectl 手工创建了该 Subnet，State 中没有记录（未 import）。',
    commands: [{ cmd: 'terraform state list', purpose: '查看 State 中的资源' }, { cmd: 'terraform plan', purpose: '查看计划' }],
    hints: ['State 是 Terraform 对“现实”的记忆'],
    fix: '使用 terraform import（或 import 块）把资源纳入 State，再次 plan 确认无变更。',
    summary: '带外变更造成 Drift；应 import 或删除后由 Terraform 统一管理。',
    sampleOutput: SAMPLE + '$ terraform state list | grep subnet\n(no output)\n$ terraform plan\n  # kubernetes_manifest.cloudlab["Subnet/_/cl-aws-private-1a"] will be created\nError: Cannot create resource that already exists',
    options: ['Provider 版本不兼容', '资源存在但不在 State 中', 'State Lock 未释放', 'kubeconfig 错误'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'rbac-forbidden', title: 'Kubernetes RBAC Forbidden', category: 'Kubernetes',
    symptom: 'CloudLab 后端创建 Subnet 时返回 403。',
    task: '判断根因。',
    cause: 'cloudlab-operator ServiceAccount 的 ClusterRole 未包含 kubeovn.io/subnets 的 create 权限。',
    commands: [{ cmd: 'kubectl auth can-i create subnets.kubeovn.io --as=system:serviceaccount:cloudlab-system:cloudlab-api', purpose: '验证权限' }],
    hints: ['注意 API Group'],
    fix: '在 ClusterRole 中为 apiGroups: ["kubeovn.io"] resources: ["subnets"] 添加 create。',
    summary: 'RBAC 按 apiGroup + resource + verb 精确授权。',
    sampleOutput: SAMPLE + 'subnets.kubeovn.io is forbidden: User "system:serviceaccount:cloudlab-system:cloudlab-api" cannot create resource "subnets" in API group "kubeovn.io" at the cluster scope',
    options: ['CRD 未安装', 'ClusterRole 缺少权限', 'Subnet CIDR 冲突', 'Webhook 超时'],
    answer: 1,
  },
  {
    kind: 'diag', id: 'db-timeout', title: '数据库连接超时', category: 'Application',
    symptom: '监控服务连接 PostgreSQL 超时 (timeout expired)。',
    task: '判断根因。',
    cause: 'NetworkPolicy 只允许带 tier=app 标签的 Pod 访问数据库，而新 Worker 的标签是 tier=worker。',
    commands: [{ cmd: 'kubectl get networkpolicy -n cl-aws-database-1a -o yaml', purpose: '查看策略' }, { cmd: 'nc -vz postgres 5432', purpose: 'TCP 测试' }],
    hints: ['超时 ≠ 拒绝：包被丢弃'],
    fix: '调整 NetworkPolicy 的 podSelector / namespaceSelector，或修正 Worker 标签。',
    summary: '超时多为过滤或路由问题；refused 多为端口无监听。',
    sampleOutput: SAMPLE + 'psql: error: connection to server at "10.10.3.10", port 5432 failed: timeout expired\n---\ningress:\n- from:\n  - podSelector:\n      matchLabels:\n        tier: app',
    options: ['数据库密码错误', 'NetworkPolicy 未允许该 Pod', '数据库进程未启动', '连接池耗尽'],
    answer: 1,
  },
];
