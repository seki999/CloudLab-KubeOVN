/**
 * Tiny HCL writer whose output is already `terraform fmt` clean:
 * - two-space indentation
 * - `=` aligned across consecutive single-line attributes
 * - blank line between top-level blocks
 */

export interface Attr {
  kind: 'attr';
  key: string;
  /** raw HCL expression */
  expr: string;
}
export interface Block {
  kind: 'block';
  type: string;
  labels: string[];
  body: Item[];
}
export interface Blank {
  kind: 'blank';
}
export interface Comment {
  kind: 'comment';
  text: string;
}
export type Item = Attr | Block | Blank | Comment;

export const attr = (key: string, expr: string): Attr => ({ kind: 'attr', key, expr });
export const block = (type: string, labels: string[], body: Item[]): Block => ({ kind: 'block', type, labels, body });
export const blank = (): Blank => ({ kind: 'blank' });
export const comment = (text: string): Comment => ({ kind: 'comment', text });

/** quoted HCL string literal */
export function q(s: string): string {
  return JSON.stringify(s).replace(/\$\{/g, '$${').replace(/%\{/g, '%%{');
}
export function list(items: string[]): string {
  return `[${items.join(', ')}]`;
}
/** reference expression, e.g. ref('aws_vpc', 'main', 'id') */
export function ref(type: string, name: string, attribute = 'id'): string {
  return `${type}.${name}.${attribute}`;
}

/** Terraform identifiers: letters, digits, underscores, dashes; must not start with a digit. */
export function tfName(s: string): string {
  const n = s.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return /^[a-z_]/.test(n) ? n : `r_${n}`;
}

function renderBody(items: Item[], indent: number): string {
  const pad = '  '.repeat(indent);
  let out = '';
  let group: Attr[] = [];
  const flush = () => {
    if (!group.length) return;
    const w = Math.max(...group.map((a) => a.key.length));
    for (const a of group) out += `${pad}${a.key.padEnd(w)} = ${a.expr}\n`;
    group = [];
  };
  items.forEach((it, i) => {
    if (it.kind === 'attr') {
      // multi-line expressions end alignment groups (as terraform fmt does)
      if (it.expr.includes('\n')) {
        flush();
        out += `${pad}${it.key} = ${it.expr.split('\n').join(`\n${pad}`)}\n`;
      } else group.push(it);
      return;
    }
    flush();
    if (it.kind === 'blank') {
      out += '\n';
    } else if (it.kind === 'comment') {
      out += it.text.split('\n').map((l) => `${pad}# ${l}`.trimEnd()).join('\n') + '\n';
    } else {
      // nested blocks are separated from preceding attributes by a blank line
      const prev = items[i - 1];
      if (prev && prev.kind === 'attr') out += '\n';
      out += renderBlock(it, indent);
    }
  });
  flush();
  return out;
}

export function renderBlock(b: Block, indent = 0): string {
  const pad = '  '.repeat(indent);
  const head = [b.type, ...b.labels.map((l) => q(l))].join(' ');
  if (b.body.length === 0) return `${pad}${head} {\n${pad}}\n`;
  return `${pad}${head} {\n${renderBody(b.body, indent + 1)}${pad}}\n`;
}

export function renderFile(items: (Block | Comment)[]): string {
  return items
    .map((it) => (it.kind === 'comment' ? it.text.split('\n').map((l) => `# ${l}`.trimEnd()).join('\n') + '\n' : renderBlock(it)))
    .join('\n');
}

/** HCL object rendered on multiple lines (terraform fmt aligns keys). */
export function object(entries: [string, string][], indent = 0): string {
  if (!entries.length) return '{}';
  const w = Math.max(...entries.map(([k]) => k.length));
  const pad = '  '.repeat(indent + 1);
  return `{\n${entries.map(([k, v]) => `${pad}${k.padEnd(w)} = ${v}`).join('\n')}\n${'  '.repeat(indent)}}`;
}
