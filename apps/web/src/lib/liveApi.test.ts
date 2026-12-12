import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveApiError, LiveUnavailableError, apiBase, liveApi } from './liveApi';

function respond(status: number, body: unknown, type = 'application/json') {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': type } }));
}

afterEach(() => vi.unstubAllGlobals());

describe('liveApi', () => {
  it('uses the same-origin /api/v1 base', () => {
    expect(apiBase()).toMatch(/\/api\/v1$/);
  });

  it('sends the CSRF header and JSON on state-changing requests only', async () => {
    const f = respond(201, { id: 'p1' });
    vi.stubGlobal('fetch', f);
    await liveApi.plan({ action: 'destroy', lab: 'lesson06' });
    const init = f.mock.calls[0][1]!;
    const h = init.headers as Record<string, string>;
    expect(init.method).toBe('POST');
    expect(h['X-CloudLab-Request']).toBe('1');
    expect(h['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual({ action: 'destroy', lab: 'lesson06' });

    const g = respond(200, []);
    vi.stubGlobal('fetch', g);
    await liveApi.executions();
    expect((g.mock.calls[0][1]!.headers as Record<string, string>)['X-CloudLab-Request']).toBeUndefined();
  });

  it('treats an HTML page (GitHub Pages / SPA fallback) as "no backend", never as data', async () => {
    vi.stubGlobal('fetch', respond(404, '<!doctype html><title>404</title>', 'text/html'));
    await expect(liveApi.state()).rejects.toBeInstanceOf(LiveUnavailableError);
    vi.stubGlobal('fetch', respond(200, '<!doctype html>', 'text/html'));
    await expect(liveApi.state()).rejects.toBeInstanceOf(LiveUnavailableError);
  });

  it('posts probes as structured fields with the CSRF header', async () => {
    const f = respond(200, { id: 'ab12cd34', ok: true, output: '3 packets received' });
    vi.stubGlobal('fetch', f);
    const r = await liveApi.probe({ namespace: 'cl-lesson06', pod: 'aws-web', type: 'tcp', target: '10.10.2.2', port: 80 });
    expect(r.ok).toBe(true);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/v1/probes');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['X-CloudLab-Request']).toBe('1');
    expect(JSON.parse(init?.body as string)).toEqual({ namespace: 'cl-lesson06', pod: 'aws-web', type: 'tcp', target: '10.10.2.2', port: 80 });
  });

  it('treats a network failure as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(liveApi.health()).rejects.toBeInstanceOf(LiveUnavailableError);
  });

  it('surfaces API errors with their details', async () => {
    vi.stubGlobal('fetch', respond(422, { error: 'the manifest breaks CloudLab safety rules', details: ['object 1: hostNetwork is not allowed'] }));
    const err = await liveApi.plan({ action: 'apply', manifest: 'x', lab: 'l' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LiveApiError);
    expect((err as LiveApiError).status).toBe(422);
    expect((err as LiveApiError).details).toEqual(['object 1: hostNetwork is not allowed']);
  });

  it('reports "cluster unreachable" health instead of failing', async () => {
    vi.stubGlobal('fetch', respond(503, { api: 'ok', cluster: 'unreachable', error: 'dial tcp: timeout' }));
    await expect(liveApi.health()).resolves.toMatchObject({ cluster: 'unreachable' });
  });
});
