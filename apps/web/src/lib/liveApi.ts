/**
 * Client for the LIVE LAB API (services/api). The API is served on the same origin as
 * the console inside the lab VM (nginx proxies /api/). On GitHub Pages there is no API:
 * every call fails with LiveUnavailableError and the console stays in SIMULATION.
 * Nothing returned here is ever cached in browser storage.
 */

export type Op = 'create' | 'update' | 'delete' | 'no-op';

export interface Ref {
  group?: string;
  version: string;
  kind: string;
  namespace?: string;
  name: string;
}

export interface FieldChange {
  path: string;
  old?: string;
  new?: string;
}

export interface Change {
  ref: Ref;
  op: Op;
  fields?: FieldChange[];
  note?: string;
  error?: string;
}

export interface Plan {
  id: string;
  action: 'apply' | 'destroy' | 'rollback';
  lab?: string;
  source: string;
  rollbackOf?: string;
  createdAt: string;
  expiresAt: string;
  changes: Change[];
  summary: { create: number; update: number; delete: number; noop: number; errors: number };
  executable: boolean;
  confirmCode: string;
  status: string;
  executionId?: string;
}

export interface ExecItem {
  ref: Ref;
  op: Op;
  afterUid?: string;
  error?: string;
}

export interface Check {
  ref: Ref;
  ok: boolean;
  detail: string;
}

export interface Execution {
  id: string;
  planId: string;
  action: string;
  lab?: string;
  source: string;
  rollbackOf?: string;
  startedAt: string;
  finishedAt: string;
  status: 'succeeded' | 'failed';
  error?: string;
  items: ExecItem[];
  checks?: Check[];
  rolledBackBy?: string;
}

export interface Health {
  api: string;
  version: string;
  mode: string;
  target: string;
  cluster: 'ok' | 'unreachable';
  kubernetesVersion?: string;
  error?: string;
}

export interface LiveState {
  source: 'live';
  generatedAt: string;
  kubernetesVersion: string;
  kubeOvnVersion: string;
  nodes: { name: string; ready: boolean; kubeletVersion: string; internalIP: string }[];
  vpcs: { name: string; lab?: string; managed: boolean; namespaces: string[]; staticRoutes: string[]; peerings: string[]; subnets: string[] }[];
  subnets: { name: string; lab?: string; managed: boolean; vpc: string; cidr: string; gateway: string; namespaces: string[]; usingIPs: number; availableIPs: number; ready: boolean }[];
  securityGroups: { name: string; lab?: string; ingressRules: number; egressRules: number }[];
  labNamespaces: { name: string; lab?: string; pods: { namespace: string; name: string; lab?: string; phase: string; ready: boolean; ip: string; subnet?: string }[] }[];
  labs: string[];
  warnings?: string[];
}

export interface LabManifest {
  id: string;
  slug: string;
  label: string;
  files: string[];
  setup?: string;
  /** API checks exist (labs/NN/verify.yaml); partial = some checks need `cloudlab lab verify` */
  verify?: 'full' | 'partial';
}

export interface VerifyReport {
  lab: string;
  coverage: 'full' | 'partial';
  notCovered?: string[];
  passed: boolean;
  checks: { name: string; kind: string; ok: boolean; detail: string }[];
  startedAt: string;
  finishedAt: string;
}

export interface AuditEntry {
  time: string;
  actor: string;
  action: string;
  lab?: string;
  planId?: string;
  executionId?: string;
  objects?: string[];
  result: string;
  detail?: string;
}

export type ProbeType = 'ping' | 'tcp' | 'traceroute';

export interface ProbeRequest {
  namespace: string;
  pod: string;
  type: ProbeType;
  target: string;
  port?: number;
}

export interface ProbeResult {
  id: string;
  type: ProbeType;
  source: string;
  sourceIP: string;
  probeIP: string;
  subnet?: string;
  securityGroups?: string;
  target: string;
  port?: number;
  command: string;
  ok: boolean;
  exitCode: number;
  output: string;
  note?: string;
  startedAt: string;
  finishedAt: string;
}

export interface LocalText {
  zh: string;
  en: string;
  ja: string;
}

export interface FaultInfo {
  id: string;
  lesson: string;
  slug: string;
  lab: string;
  title: LocalText;
  symptom: LocalText;
  hint: LocalText;
  breaks: string[];
  manifest: string;
  source: string;
}

export type PlanRequest =
  | { action: 'apply'; labId: string; lab?: string }
  | { action: 'fault'; faultId: string }
  | { action: 'apply'; manifest: string; lab: string }
  | { action: 'destroy'; lab: string }
  | { action: 'rollback'; executionId: string };

/** The API is not reachable (static hosting, VM stopped, tunnel down). */
export class LiveUnavailableError extends Error {}

/** The API answered with an error. */
export class LiveApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details: string[] = [],
  ) {
    super(message);
  }
}

export function apiBase(): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base.endsWith('/') ? base : `${base}/`}api/v1`;
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    // required by the API for every state-changing request (CSRF guard)
    headers['X-CloudLab-Request'] = '1';
  }
  let res: Response;
  try {
    res = await fetch(apiBase() + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (e) {
    throw new LiveUnavailableError(`LIVE LAB API not reachable: ${(e as Error).message}`);
  }
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    // e.g. GitHub Pages 404 page or the SPA fallback: there is no API here
    throw new LiveUnavailableError(`LIVE LAB API not available here (HTTP ${res.status}, ${type || 'no content type'})`);
  }
  const data = (await res.json()) as unknown;
  if (!res.ok) {
    const d = data as { error?: string; details?: string[] };
    if (res.status === 503 && (data as Health).api === 'ok') return data as T; // health: API up, cluster down
    throw new LiveApiError(d.error ?? `HTTP ${res.status}`, res.status, d.details ?? []);
  }
  return data as T;
}

export const liveApi = {
  health: () => call<Health>('GET', '/health'),
  state: () => call<LiveState>('GET', '/state'),
  labs: () => call<LabManifest[]>('GET', '/labs'),
  plan: (req: PlanRequest) => call<Plan>('POST', '/plans', req),
  execute: (planId: string, confirm: string) => call<Execution>('POST', `/plans/${encodeURIComponent(planId)}/execute`, { confirm }),
  executions: () => call<Execution[]>('GET', '/executions'),
  audit: (limit = 30) => call<AuditEntry[]>('GET', `/audit?limit=${limit}`),
  probe: (req: ProbeRequest) => call<ProbeResult>('POST', '/probes', req),
  probes: () => call<ProbeResult[]>('GET', '/probes'),
  faults: () => call<FaultInfo[]>('GET', '/faults'),
  verifyLab: (id: string) => call<VerifyReport>('POST', `/labs/${encodeURIComponent(id)}/verify`, {}),
};

export function refString(r: Ref): string {
  const kind = r.group ? `${r.kind}.${r.group}` : r.kind;
  return r.namespace ? `${kind} ${r.namespace}/${r.name}` : `${kind} ${r.name}`;
}
