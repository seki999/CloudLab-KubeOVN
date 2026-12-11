/**
 * Browser labs: each lab loads a deliberately incomplete/broken topology, the learner
 * edits it in the console, and `verifyLab` judges the result with the packet engine
 * and static validation. Everything is SIMULATION — no real resources are involved.
 */
import { evaluateAcl } from './security';
import type { AppProtocol, Topology } from './model';
import { simulatePacket } from './packet';
import type { PacketResult } from './packet';
import { EXTERNAL_WEB_IP, INTERNET_CLIENT_IP, TopologyBuilder, addAwsVpc, addOciVcn, addVirtualWan, acl, r, rule } from './presets';
import { validateTopology } from './validate';

export interface LocalizedText {
  zh: string;
  en: string;
  ja: string;
}

export interface CheckResult {
  pass: boolean;
  detail: string;
}

export interface LabCheck {
  id: string;
  label: string;
  run: (t: Topology) => CheckResult;
}

export interface BrowserLab {
  id: string;
  /** related lesson number (1-30) */
  lesson: number;
  title: LocalizedText;
  difficulty: 1 | 2 | 3;
  minutes: number;
  scenario: string;
  objectives: string[];
  tasks: string[];
  hints: string[];
  solution: string;
  setup: () => Topology;
  checks: LabCheck[];
}

function probe(t: Topology, src: string, dstIp: string, protocol: AppProtocol, dstPort?: number): PacketResult {
  const isInstance = t.instances.some((i) => i.id === src);
  return simulatePacket(t, isInstance ? { srcInstanceId: src, dstIp, protocol, dstPort } : { srcIp: src, dstIp, protocol, dstPort });
}

function expectSuccess(label: string, id: string, src: string, dst: string, protocol: AppProtocol, port?: number): LabCheck {
  return {
    id,
    label,
    run: (t) => {
      const res = probe(t, src, dst, protocol, port);
      return res.success
        ? { pass: true, detail: `OK — ${res.hops.length} hops, return path OK.` }
        : { pass: false, detail: `${res.dropCode}: ${res.dropReason}` };
    },
  };
}

function expectBlocked(label: string, id: string, src: string, dst: string, protocol: AppProtocol, port?: number, codes?: string[]): LabCheck {
  return {
    id,
    label,
    run: (t) => {
      const res = probe(t, src, dst, protocol, port);
      if (res.success) return { pass: false, detail: 'Traffic is allowed but should be blocked.' };
      if (codes && !codes.includes(res.dropCode ?? '')) {
        return { pass: false, detail: `Blocked, but by ${res.dropCode} (expected ${codes.join(' / ')}): ${res.dropReason}` };
      }
      return { pass: true, detail: `Blocked as expected (${res.dropCode}).` };
    },
  };
}

function noValidationErrors(codes?: string[]): LabCheck {
  return {
    id: 'validation',
    label: codes ? `没有 ${codes.join(' / ')} 配置错误` : '拓扑静态校验无错误 (validateTopology)',
    run: (t) => {
      const errs = validateTopology(t).filter((i) => i.severity === 'error' && (!codes || codes.includes(i.code)));
      return errs.length === 0 ? { pass: true, detail: 'No errors.' } : { pass: false, detail: errs.map((e) => e.message).join(' | ') };
    },
  };
}

const awsOnly = (name: string, mutate: (b: TopologyBuilder) => void = () => undefined) => () => {
  const b = new TopologyBuilder(name);
  addAwsVpc(b, { wan: false });
  mutate(b);
  return b.build();
};

export const BROWSER_LABS: BrowserLab[] = [
  {
    id: 'vpc-subnet-design',
    lesson: 6,
    title: { zh: '设计 AWS 模拟 VPC 的四层子网', en: 'Design the four-tier subnets of the AWS-style VPC', ja: 'AWS 風 VPC の 4 層サブネット設計' },
    difficulty: 1,
    minutes: 15,
    scenario: '你拿到了一个空的 VPC aws-tokyo-vpc (10.10.0.0/16)，需要按照课程标准规划 Public / Private / Database / Management 四个子网。',
    objectives: ['理解 VPC CIDR 与 Subnet CIDR 的包含关系', '按照角色 (tier) 划分子网'],
    tasks: [
      '在 Subnets 页面创建 Public Subnet 10.10.1.0/24 (tier=public)',
      '创建 Private Subnet 10.10.2.0/24 (tier=private)',
      '创建 Database Subnet 10.10.3.0/24 (tier=database)',
      '创建 Management Subnet 10.10.4.0/24 (tier=management)',
    ],
    hints: ['子网 CIDR 必须完全落在 VPC CIDR 内部', '同一 VPC 内的子网不能重叠', 'tier 字段决定子网在课程中的角色'],
    solution: '在 Subnets 页面选择 VPC aws-tokyo-vpc，依次添加四个 /24 子网，tier 分别为 public/private/database/management。',
    setup: () => new TopologyBuilder('lab-vpc-subnet-design').vpc('vpc-aws', 'aws-tokyo-vpc', 'aws', 'tokyo', '10.10.0.0/16').build(),
    checks: [
      ...([
        ['public', '10.10.1.0/24'],
        ['private', '10.10.2.0/24'],
        ['database', '10.10.3.0/24'],
        ['management', '10.10.4.0/24'],
      ] as const).map(([tier, cidr]) => ({
        id: `subnet-${tier}`,
        label: `存在 ${tier} 子网 ${cidr}`,
        run: (t: Topology): CheckResult => {
          const s = t.subnets.find((x) => x.vpcId === 'vpc-aws' && x.cidr === cidr);
          if (!s) return { pass: false, detail: `No subnet with CIDR ${cidr} in aws-tokyo-vpc.` };
          return s.tier === tier ? { pass: true, detail: `${s.name} OK` } : { pass: false, detail: `${s.name} has tier ${s.tier}, expected ${tier}.` };
        },
      })),
      noValidationErrors(),
    ],
  },
  {
    id: 'ipam-cidr-fix',
    lesson: 8,
    title: { zh: 'IPAM：修复 CIDR 重叠与保留地址', en: 'IPAM: fix overlapping CIDRs and reserved addresses', ja: 'IPAM：CIDR 重複と予約アドレスの修正' },
    difficulty: 1,
    minutes: 20,
    scenario: '同事手工规划的 OCI VCN 存在三处 IPAM 错误：子网重叠、实例使用了平台保留地址、实例 IP 不在所属子网内。',
    objectives: ['识别子网重叠', '理解各云平台在子网内保留的地址', '理解 IP 必须属于子网'],
    tasks: [
      '把 oci-database 子网从 10.20.2.0/23 改为 10.20.3.0/24，消除与 oci-private 的重叠',
      '把 oci-web-1 的 IP 从保留地址 10.20.1.1 改为 10.20.1.10',
      '把 oci-db 的 IP 改成 oci-database 子网内的地址 10.20.3.10',
    ],
    hints: ['10.20.2.0/23 覆盖 10.20.2.0 - 10.20.3.255', 'OCI 保留每个子网的网络地址、第一个地址（网关）和广播地址', '在 Overview 的“配置校验”中可以看到所有错误'],
    solution: '修改子网 CIDR 与两个实例的 IP 后，validateTopology 不再返回 SUBNET_OVERLAP / RESERVED_IP / IP_OUTSIDE_SUBNET。',
    setup: () => {
      const b = new TopologyBuilder('lab-ipam-cidr-fix');
      addOciVcn(b, { wan: false });
      const t = b.build();
      t.subnets.find((s) => s.id === 'sn-oci-db')!.cidr = '10.20.2.0/23';
      t.instances.find((i) => i.id === 'i-oci-web')!.ip = '10.20.1.1';
      t.instances.find((i) => i.id === 'i-oci-db')!.ip = '10.20.5.10';
      return t;
    },
    checks: [
      noValidationErrors(['SUBNET_OVERLAP']),
      noValidationErrors(['RESERVED_IP']),
      noValidationErrors(['IP_OUTSIDE_SUBNET']),
      expectSuccess('oci-app → oci-db tcp/5432 可达', 'app-db', 'i-oci-app', '10.20.3.10', 'tcp', 5432),
    ],
  },
  {
    id: 'internet-gateway',
    lesson: 7,
    title: { zh: 'Public Subnet：让 Web 服务器可以从 Internet 访问', en: 'Public subnet: make the web server reachable from the Internet', ja: 'パブリックサブネット：Web サーバーをインターネットから到達可能に' },
    difficulty: 1,
    minutes: 15,
    scenario: 'aws-web-1 已经有公网 IP 203.0.113.10，安全组也允许 HTTP，但 Internet 用户依然无法访问。',
    objectives: ['理解 "Public Subnet" 的定义：路由表中存在指向 IGW 的默认路由', '理解返回路径'],
    tasks: ['检查 aws-public-rt 路由表', '添加 0.0.0.0/0 → aws-igw 路由', '用 Packet Journey 从 192.0.2.50 测试 HTTP'],
    hints: ['入站方向 IGW 会把公网 IP 转换为私网 IP，但回包需要通过子网路由表找到 IGW', '仔细阅读 Packet Journey 中 Return path 的丢弃原因'],
    solution: '在 aws-public-rt 中添加 0.0.0.0/0 → igw-aws (static)。',
    setup: awsOnly('lab-internet-gateway', (b) => {
      b.t.routeTables.find((x) => x.id === 'rt-aws-public')!.routes = [];
    }),
    checks: [
      expectSuccess(`Internet ${INTERNET_CLIENT_IP} → aws-web-1 (203.0.113.10) HTTP 成功`, 'inet-web', INTERNET_CLIENT_IP, '203.0.113.10', 'http'),
      expectBlocked('Internet → aws-web-1 tcp/22 仍被拒绝', 'inet-ssh', INTERNET_CLIENT_IP, '203.0.113.10', 'tcp', 22, ['SG_INGRESS_DENY']),
    ],
  },
  {
    id: 'nat-gateway',
    lesson: 12,
    title: { zh: 'NAT Gateway：私有子网访问 Internet', en: 'NAT Gateway: Internet egress for a private subnet', ja: 'NAT ゲートウェイ：プライベートサブネットからのインターネット接続' },
    difficulty: 2,
    minutes: 20,
    scenario: 'aws-app-1 位于私有子网，需要下载外部软件包 (192.0.2.200:443)，但不能拥有公网 IP，也不能被 Internet 主动访问。',
    objectives: ['理解 SNAT / PAT', '理解 NAT Gateway 必须放在 Public Subnet 中且自身通过 IGW 出网'],
    tasks: ['在 aws-private-rt 中添加 0.0.0.0/0 → aws-natgw-1a', '不要给 aws-app-1 分配公网 IP', '验证 HTTPS 出站成功，入站访问 NAT 地址失败'],
    hints: ['NAT Gateway 所在的 Public Subnet 路由表必须有 0.0.0.0/0 → IGW', '在 Packet Journey 中观察 SNAT 前后源地址的变化'],
    solution: 'aws-private-rt 添加 0.0.0.0/0 → nat-aws。NAT 在 aws-public-1a 中，aws-public-rt 已有默认路由指向 IGW。',
    setup: awsOnly('lab-nat-gateway', (b) => {
      b.t.routeTables.find((x) => x.id === 'rt-aws-private')!.routes = [];
    }),
    checks: [
      expectSuccess(`aws-app-1 → ${EXTERNAL_WEB_IP} HTTPS 成功`, 'egress', 'i-aws-app', EXTERNAL_WEB_IP, 'https'),
      {
        id: 'via-nat',
        label: '出站流量经过 NAT Gateway（而不是给实例分配公网 IP）',
        run: (t) => {
          const app = t.instances.find((i) => i.id === 'i-aws-app');
          if (app?.publicIp) return { pass: false, detail: 'aws-app-1 must not have a public IP in this lab.' };
          const res = probe(t, 'i-aws-app', EXTERNAL_WEB_IP, 'https');
          const nat = res.hops.find((h) => h.stage === 'nat' && h.deviceId === 'nat-aws');
          return nat ? { pass: true, detail: `SNAT ${nat.nat?.before} → ${nat.nat?.after}` } : { pass: false, detail: 'No NAT Gateway hop on the path.' };
        },
      },
      expectBlocked('Internet → NAT 公网地址 203.0.113.100 主动连接被拒绝', 'inbound', INTERNET_CLIENT_IP, '203.0.113.100', 'https', undefined, ['INBOUND_NOT_ALLOWED']),
    ],
  },
  {
    id: 'longest-prefix-match',
    lesson: 9,
    title: { zh: '最长前缀匹配：在黑洞路由中放行一个子网', en: 'Longest prefix match: carve an exception out of a blackhole route', ja: 'ロンゲストプレフィックスマッチ：ブラックホール経路に例外を作る' },
    difficulty: 2,
    minutes: 20,
    scenario: '安全团队在 aws-private-rt 中添加了 10.20.0.0/16 → blackhole，阻断到 OCI 的所有流量。业务要求只允许访问 OCI 应用子网 10.20.2.0/24，数据库子网必须继续阻断。',
    objectives: ['掌握最长前缀匹配 (LPM)', '理解 blackhole 路由'],
    tasks: ['不要删除 10.20.0.0/16 blackhole 路由', '添加更具体的路由 10.20.2.0/24 → aws-tgw', '验证 OCI 应用可达而 OCI 数据库不可达'],
    hints: ['/24 比 /16 更具体，因此优先', '路由表中的 10.0.0.0/8 → TGW 也匹配，但 /16 blackhole 更长'],
    solution: 'aws-private-rt 添加 10.20.2.0/24 → tgw-aws。',
    setup: () => {
      const b = new TopologyBuilder('lab-lpm');
      addAwsVpc(b);
      addOciVcn(b);
      addVirtualWan(b);
      const t = b.build();
      t.routeTables.find((x) => x.id === 'rt-aws-private')!.routes.push(r.blackhole('10.20.0.0/16'));
      return t;
    },
    checks: [
      {
        id: 'keep-blackhole',
        label: '10.20.0.0/16 blackhole 路由仍然存在',
        run: (t) => {
          const ok = t.routeTables.find((x) => x.id === 'rt-aws-private')?.routes.some((x) => x.destination === '10.20.0.0/16' && x.target.type === 'blackhole');
          return ok ? { pass: true, detail: 'present' } : { pass: false, detail: 'The security team route was removed.' };
        },
      },
      expectSuccess('aws-app-1 → oci-app-1 tcp/8080 成功', 'oci-app', 'i-aws-app', '10.20.2.10', 'tcp', 8080),
      expectBlocked('aws-app-1 → oci-db tcp/5432 仍被 blackhole 丢弃', 'oci-db', 'i-aws-app', '10.20.3.10', 'tcp', 5432, ['BLACKHOLE']),
    ],
  },
  {
    id: 'security-group-tiers',
    lesson: 11,
    title: { zh: 'Security Group：三层架构最小权限', en: 'Security Groups: least privilege for a three-tier app', ja: 'セキュリティグループ：3 層アプリの最小権限' },
    difficulty: 2,
    minutes: 25,
    scenario: 'Web 安全组没有放行 HTTP，而数据库安全组却对 0.0.0.0/0 开放 5432。请修正为最小权限。',
    objectives: ['理解 Security Group 是有状态、仅允许规则', '使用 “安全组引用” 代替 CIDR'],
    tasks: ['aws-web-sg 放行 tcp/80 from 0.0.0.0/0', '删除 aws-db-sg 中 0.0.0.0/0 的 5432 规则', 'aws-db-sg 只允许来自 aws-app-sg 的 tcp/5432'],
    hints: ['安全组规则可以以另一个安全组作为来源', 'Security Group 没有 deny 规则：未匹配即拒绝'],
    solution: 'aws-web-sg: tcp 80 0.0.0.0/0；aws-db-sg: tcp 5432 source=aws-app-sg。',
    setup: awsOnly('lab-sg-tiers', (b) => {
      b.t.securityGroups.find((g) => g.id === 'sg-aws-web')!.ingress = [rule.tcp(443, '0.0.0.0/0')];
      b.t.securityGroups.find((g) => g.id === 'sg-aws-db')!.ingress = [rule.tcp(5432, '0.0.0.0/0', 'TEMP: open to everyone')];
      b.t.networkAcls = [];
      b.t.subnets.forEach((s) => delete s.networkAclId);
    }),
    checks: [
      expectSuccess('Internet → aws-web-1 HTTP 成功', 'web', INTERNET_CLIENT_IP, '203.0.113.10', 'http'),
      expectSuccess('aws-app-1 → aws-postgres tcp/5432 成功', 'app-db', 'i-aws-app', '10.10.3.10', 'tcp', 5432),
      expectBlocked('aws-web-1 → aws-postgres tcp/5432 被安全组拒绝', 'web-db', 'i-aws-web', '10.10.3.10', 'tcp', 5432, ['SG_INGRESS_DENY']),
      expectBlocked('aws-bastion → aws-postgres tcp/5432 被安全组拒绝', 'bastion-db', 'i-aws-bastion', '10.10.3.10', 'tcp', 5432, ['SG_INGRESS_DENY']),
    ],
  },
  {
    id: 'nacl-stateless',
    lesson: 10,
    title: { zh: 'Network ACL 无状态：修复返回流量', en: 'Stateless Network ACL: fix the return traffic', ja: 'ステートレスなネットワーク ACL：戻りトラフィックを修正' },
    difficulty: 2,
    minutes: 20,
    scenario: '数据库子网 ACL 允许了入站 5432，但应用依旧连接超时。tcpdump（真实模式）会看到 SYN 到达而 SYN-ACK 没有回去。',
    objectives: ['理解 ACL 无状态与临时端口 (ephemeral port)', '区分 Security Group 与 Network ACL'],
    tasks: ['检查 aws-database-nacl 的出站规则', '添加出站规则：allow tcp 1024-65535 → 10.10.2.0/24', '保持来自 Public Subnet (10.10.1.0/24) 的 5432 入站被 ACL 拒绝'],
    hints: ['Packet Journey 中正向 delivered=true，但 Return path 被丢弃', '客户端源端口默认 49152'],
    solution: 'aws-database-nacl egress 添加 rule 100 allow tcp 1024-65535 10.10.2.0/24。',
    setup: awsOnly('lab-nacl', (b) => {
      const a = b.t.networkAcls.find((x) => x.id === 'acl-aws-db')!;
      a.ingress = [acl(100, 'allow', 'tcp', '10.10.2.0/24', [5432, 5432])];
      a.egress = [acl(100, 'allow', 'tcp', '10.10.2.0/24', [5432, 5432])];
    }),
    checks: [
      expectSuccess('aws-app-1 → aws-postgres tcp/5432 建立连接（含返回路径）', 'app-db', 'i-aws-app', '10.10.3.10', 'tcp', 5432),
      {
        id: 'public-denied',
        label: 'ACL 仍拒绝来自 10.10.1.0/24 的 5432 入站',
        run: (t) => {
          const a = t.networkAcls.find((x) => x.id === 'acl-aws-db');
          const d = evaluateAcl(a, 'ingress', { protocol: 'tcp', peerIp: '10.10.1.10', port: 5432 });
          return d.allowed ? { pass: false, detail: 'ACL allows the public subnet.' } : { pass: true, detail: 'Denied by ACL.' };
        },
      },
    ],
  },
  {
    id: 'vpc-peering',
    lesson: 16,
    title: { zh: 'VPC Peering：双向路由', en: 'VPC Peering: routes on both sides', ja: 'VPC ピアリング：双方向のルート' },
    difficulty: 2,
    minutes: 20,
    scenario: '共享服务 VPC (10.50.0.0/16) 与应用 VPC 之间已经建立 Peering 连接，但没有任何路由。',
    objectives: ['理解 Peering 连接本身不传播路由', '理解双向路由的必要性'],
    tasks: ['aws-private-rt 添加 10.50.0.0/16 → pcx-app-shared', 'shared-rt 添加 10.10.0.0/16 → pcx-app-shared', '确认 aws-app-1 可以访问 shared-svc:443'],
    hints: ['只加一侧路由时，正向 delivered 但 Return path 失败'],
    solution: '两侧路由表分别添加指向对端 CIDR 的 peering 路由。',
    setup: awsOnly('lab-vpc-peering', (b) => {
      b.vpc('vpc-shared', 'aws-shared-services-vpc', 'aws', 'tokyo', '10.50.0.0/16')
        .gateway({ id: 'pcx-app-shared', name: 'pcx-app-shared', type: 'peering', provider: 'aws', region: 'tokyo', vpcIds: ['vpc-aws', 'vpc-shared'] })
        .routeTable('rt-shared', 'shared-rt', 'vpc-shared', [])
        .subnet('sn-shared', 'shared-private', 'vpc-shared', '10.50.1.0/24', 'private', 'tokyo-a', 'rt-shared')
        .sg('sg-shared', 'shared-svc-sg', 'vpc-shared', [rule.tcp(443, '10.10.0.0/16')])
        .instance({ id: 'i-shared', name: 'shared-svc', kind: 'vm', subnetId: 'sn-shared', ip: '10.50.1.20', securityGroupIds: ['sg-shared'], listeners: [{ protocol: 'tcp', port: 443 }] });
    }),
    checks: [expectSuccess('aws-app-1 → shared-svc HTTPS 成功', 'peering', 'i-aws-app', '10.50.1.20', 'https')],
  },
  {
    id: 'peering-non-transitive',
    lesson: 16,
    title: { zh: 'Peering 不具有传递性', en: 'Peering is not transitive', ja: 'ピアリングは推移的ではない' },
    difficulty: 3,
    minutes: 25,
    scenario: 'VPC A (10.10/16) ↔ B (10.50/16) 和 B ↔ C (10.60/16) 都已 Peering，有人在 A 中添加了 10.60.0.0/16 → pcx-a-b 期望经 B 中转到 C，结果失败。',
    objectives: ['理解 Peering 的非传递性', '掌握两种正确方案：新增 A↔C Peering 或使用 Transit Gateway'],
    tasks: ['创建一个连接 A 与 C 的 Peering Gateway（或 Transit Gateway）', '修改 A 与 C 的路由表', '确认 aws-app-1 → vpc-c-app 成功'],
    hints: ['Gateways 页面可以新建 peering 类型网关，vpcIds 选择 vpc-aws 与 vpc-c', '记得在 C 侧添加回程路由'],
    solution: '新建 pcx-a-c (vpc-aws, vpc-c)；aws-private-rt: 10.60.0.0/16 → pcx-a-c；c-rt: 10.10.0.0/16 → pcx-a-c。',
    setup: awsOnly('lab-peering-transitive', (b) => {
      b.vpc('vpc-b', 'vpc-b-shared', 'aws', 'tokyo', '10.50.0.0/16')
        .vpc('vpc-c', 'vpc-c-partner', 'aws', 'osaka', '10.60.0.0/16')
        .gateway({ id: 'pcx-a-b', name: 'pcx-a-b', type: 'peering', vpcIds: ['vpc-aws', 'vpc-b'] })
        .gateway({ id: 'pcx-b-c', name: 'pcx-b-c', type: 'peering', vpcIds: ['vpc-b', 'vpc-c'] })
        .routeTable('rt-b', 'b-rt', 'vpc-b', [r.gw('10.10.0.0/16', 'pcx-a-b'), r.gw('10.60.0.0/16', 'pcx-b-c')])
        .routeTable('rt-c', 'c-rt', 'vpc-c', [r.gw('10.50.0.0/16', 'pcx-b-c')])
        .subnet('sn-b', 'b-private', 'vpc-b', '10.50.1.0/24', 'private', 'tokyo-a', 'rt-b')
        .subnet('sn-c', 'c-private', 'vpc-c', '10.60.1.0/24', 'private', 'osaka-a', 'rt-c')
        .sg('sg-c', 'c-app-sg', 'vpc-c', [rule.tcp(8080, '10.0.0.0/8'), rule.icmp('10.0.0.0/8')])
        .instance({ id: 'i-c', name: 'vpc-c-app', kind: 'vm', subnetId: 'sn-c', ip: '10.60.1.10', securityGroupIds: ['sg-c'], listeners: [{ protocol: 'tcp', port: 8080 }] });
      const rt = b.t.routeTables.find((x) => x.id === 'rt-aws-private')!;
      rt.routes.push(r.gw('10.50.0.0/16', 'pcx-a-b'), r.gw('10.60.0.0/16', 'pcx-a-b'));
    }),
    checks: [
      expectSuccess('aws-app-1 → vpc-c-app tcp/8080 成功', 'a-c', 'i-aws-app', '10.60.1.10', 'tcp', 8080),
      {
        id: 'not-via-b',
        label: '路径不经过 pcx-a-b',
        run: (t) => {
          const res = probe(t, 'i-aws-app', '10.60.1.10', 'tcp', 8080);
          return res.path.includes('pcx-a-b') ? { pass: false, detail: 'Path still uses pcx-a-b.' } : { pass: true, detail: 'OK' };
        },
      },
    ],
  },
  {
    id: 'hybrid-direct-connect',
    lesson: 19,
    title: { zh: '虚拟专线：TGW ⇄ DX ⇄ DRG 回程路由', en: 'Virtual private line: TGW ⇄ DX ⇄ DRG return route', ja: '仮想専用線：TGW ⇄ DX ⇄ DRG の戻り経路' },
    difficulty: 3,
    minutes: 30,
    scenario: 'AWS 侧已经通过虚拟 Direct Connect 学到了 OCI 路由，但 OCI DRG 没有通往 AWS 的路由，导致单向通信。（这是对 DX / FastConnect / DRG 的教学抽象，不是真实云服务。）',
    objectives: ['理解混合云中双向路由传播', '理解 DRG / TGW 路由表与 VPC 路由表的分工'],
    tasks: ['在 Gateways 页面检查 oci-drg 的路由表', '添加 10.10.0.0/16 → dx-tokyo-primary (bgp)', '验证 aws-app-1 ↔ oci-app-1 双向连通'],
    hints: ['使用 Packet Journey 观察 Return path 在哪一个网关失败'],
    solution: 'oci-drg routes 添加 10.10.0.0/16 → dx-tokyo (origin bgp)。',
    setup: () => {
      const b = new TopologyBuilder('lab-hybrid-dx');
      addAwsVpc(b);
      addOciVcn(b);
      addVirtualWan(b);
      const t = b.build();
      t.gateways.find((g) => g.id === 'drg-oci')!.routes = [r.vpc('10.20.0.0/16', 'vpc-oci')];
      return t;
    },
    checks: [
      expectSuccess('aws-app-1 → oci-app-1 tcp/8080 双向成功', 'aws-oci', 'i-aws-app', '10.20.2.10', 'tcp', 8080),
      expectSuccess('oci-app-1 → aws-app-1 ICMP 成功', 'oci-aws', 'i-oci-app', '10.10.2.10', 'icmp'),
    ],
  },
  {
    id: 'dual-region-failover',
    lesson: 20,
    title: { zh: '东京 / 大阪双线路故障切换', en: 'Tokyo / Osaka dual-line failover', ja: '東京 / 大阪 2 回線フェイルオーバー' },
    difficulty: 3,
    minutes: 30,
    scenario: 'TGW 只配置了指向 dx-tokyo-primary 的静态路由。东京线路故障时流量被黑洞，备用的大阪线路没有被使用。',
    objectives: ['理解静态路由不会自动撤销', '理解 BGP 路由撤销 + metric 实现主备切换'],
    tasks: [
      '在 Gateways 页面将 dx-tokyo-primary 设置为 down，复现故障',
      '把 aws-tgw 的 10.20.0.0/16 路由改为 BGP，并为 dx-osaka-backup 添加一条 metric 更大的 BGP 路由',
      '验证：东京线路正常时走东京，故障时自动走大阪',
    ],
    hints: ['同一前缀、相同长度时比较 metric，越小越优先', 'origin=static 的路由在下一跳故障时不会被撤销'],
    solution: 'aws-tgw: 10.20.0.0/16 → dx-tokyo (bgp, metric 10); 10.20.0.0/16 → dx-osaka (bgp, metric 20)。',
    setup: () => {
      const b = new TopologyBuilder('lab-failover');
      addAwsVpc(b);
      addOciVcn(b);
      addVirtualWan(b);
      const t = b.build();
      const tgw = t.gateways.find((g) => g.id === 'tgw-aws')!;
      tgw.routes = [r.vpc('10.10.0.0/16', 'vpc-aws'), r.gw('10.20.0.0/16', 'dx-tokyo', 'static')];
      return t;
    },
    checks: [
      {
        id: 'primary',
        label: '东京线路正常时，流量经过 dx-tokyo-primary',
        run: (t) => {
          const c = structuredClone(t);
          c.gateways.forEach((g) => { if (g.id === 'dx-tokyo' || g.id === 'dx-osaka') g.state = 'up'; });
          const res = probe(c, 'i-aws-app', '10.20.2.10', 'tcp', 8080);
          if (!res.success) return { pass: false, detail: `${res.dropCode}: ${res.dropReason}` };
          return res.path.includes('dx-tokyo') ? { pass: true, detail: 'Primary path in use.' } : { pass: false, detail: 'Traffic does not prefer the Tokyo primary line.' };
        },
      },
      {
        id: 'failover',
        label: '东京线路故障时，流量自动切换到 dx-osaka-backup',
        run: (t) => {
          const c = structuredClone(t);
          c.gateways.forEach((g) => { if (g.id === 'dx-tokyo') g.state = 'down'; if (g.id === 'dx-osaka') g.state = 'up'; });
          const res = probe(c, 'i-aws-app', '10.20.2.10', 'tcp', 8080);
          if (!res.success) return { pass: false, detail: `${res.dropCode}: ${res.dropReason}` };
          return res.path.includes('dx-osaka') ? { pass: true, detail: 'Failover OK.' } : { pass: false, detail: 'Backup line not used.' };
        },
      },
    ],
  },
];

export function getLab(id: string): BrowserLab | undefined {
  return BROWSER_LABS.find((l) => l.id === id);
}

export interface LabVerification {
  labId: string;
  passed: boolean;
  results: (CheckResult & { id: string; label: string })[];
  verifiedAt: string;
}

export function verifyLab(lab: BrowserLab, t: Topology): LabVerification {
  const results = lab.checks.map((c) => {
    let res: CheckResult;
    try {
      res = c.run(t);
    } catch (e) {
      res = { pass: false, detail: `Check crashed: ${(e as Error).message}` };
    }
    return { id: c.id, label: c.label, ...res };
  });
  return { labId: lab.id, passed: results.every((x) => x.pass), results, verifiedAt: new Date().toISOString() };
}
