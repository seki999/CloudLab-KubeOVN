import MarkdownIt from 'markdown-it';

const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Code fences get a header with language + copy button (handled by event delegation).
md.renderer.rules.fence = (tokens, idx) => {
  const tok = tokens[idx];
  const lang = escapeHtml(tok.info.trim().split(/\s+/)[0] || 'text');
  return `<div class="code-block"><div class="code-head"><span>${lang}</span><button type="button" class="copy-btn small" data-copy>Copy</button></div><pre><code class="lang-${lang}">${escapeHtml(tok.content)}</code></pre></div>`;
};

// External links open in a new tab without leaking the opener.
const defaultLink = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = String(tokens[idx].attrGet('href') ?? '');
  if (/^https?:/.test(href)) {
    tokens[idx].attrSet('target', '_blank');
    tokens[idx].attrSet('rel', 'noopener noreferrer');
  }
  return defaultLink(tokens, idx, options, env, self);
};

export function renderMarkdown(src: string): string {
  return md.render(src);
}
