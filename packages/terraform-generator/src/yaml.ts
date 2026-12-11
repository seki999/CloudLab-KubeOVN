/** Minimal, dependency-free YAML emitter for plain JSON-like data (manifests). */

type Json = string | number | boolean | null | Json[] | { [k: string]: Json | undefined };

const PLAIN_SAFE = /^[A-Za-z0-9_./-][A-Za-z0-9_./:@ +=&!<>,()-]*$/;
const RESERVED = /^(true|false|yes|no|on|off|null|~|y|n)$/i;
const NUMERIC = /^[-+]?(\d[\d_]*)?(\.\d*)?([eE][-+]?\d+)?$/;

export function yamlScalar(v: string | number | boolean | null): string {
  if (v === null) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v === '') return '""';
  if (PLAIN_SAFE.test(v) && !RESERVED.test(v) && !NUMERIC.test(v) && !v.endsWith(' ') && !v.includes(': ') && !v.includes(' #')) return v;
  return JSON.stringify(v);
}

function isScalar(v: Json): v is string | number | boolean | null {
  return v === null || typeof v !== 'object';
}

export function toYaml(value: Json, indent = 0): string {
  const pad = ' '.repeat(indent);
  if (isScalar(value)) return `${pad}${yamlScalar(value)}\n`;
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]\n`;
    return value
      .map((item) => {
        if (isScalar(item)) return `${pad}- ${yamlScalar(item)}\n`;
        const inner = toYaml(item, indent + 2);
        // put first line after "- "
        return `${pad}- ${inner.slice(indent + 2)}`;
      })
      .join('');
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined) as [string, Json][];
  if (entries.length === 0) return `${pad}{}\n`;
  return entries
    .map(([k, v]) => {
      const key = yamlScalar(k);
      if (isScalar(v)) return `${pad}${key}: ${yamlScalar(v)}\n`;
      if (Array.isArray(v) && v.length === 0) return `${pad}${key}: []\n`;
      if (!Array.isArray(v) && Object.keys(v).length === 0) return `${pad}${key}: {}\n`;
      return `${pad}${key}:\n${toYaml(v, Array.isArray(v) ? indent : indent + 2)}`;
    })
    .join('');
}

export function toYamlDocuments(docs: Json[], header?: string): string {
  const head = header ? header.split('\n').map((l) => (l ? `# ${l}` : '#')).join('\n') + '\n' : '';
  return head + docs.map((d) => toYaml(d)).join('---\n');
}

export type { Json };
