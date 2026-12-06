import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from './route.ts';

test('normalizes uppercase ISO code and buffers SVG bytes with cache headers', async (t) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 15"><rect width="20" height="15"/></svg>';
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.ok(url.endsWith('/api/faceit/flags/es'));
    return new Response(svg, {
      status: 200,
      headers: { 'content-type': 'image/svg+xml' },
    });
  });

  const res = await GET(new Request('http://localhost/api/faceit/flags/ES'), {
    params: Promise.resolve({ code: ' ES ' }),
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/svg+xml');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(await res.text(), svg);
});

test('returns 404 without calling orchestrator for invalid country codes', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response());
  for (const invalid of ['../es', 'esp', 'e', '12', '']) {
    const res = await GET(new Request('http://localhost/api/faceit/flags/bad'), {
      params: Promise.resolve({ code: invalid }),
    });
    assert.equal(res.status, 404, invalid);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('returns 204 no-store when upstream returns 404 or empty SVG body', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/xk')) {
      return new Response(null, { status: 404 });
    }
    return new Response('', { status: 200, headers: { 'content-type': 'image/svg+xml' } });
  });

  const missing = await GET(new Request('http://localhost/api/faceit/flags/xk'), {
    params: Promise.resolve({ code: 'xk' }),
  });
  assert.equal(missing.status, 204);
  assert.equal(missing.headers.get('cache-control'), 'no-store');

  const empty = await GET(new Request('http://localhost/api/faceit/flags/zz'), {
    params: Promise.resolve({ code: 'zz' }),
  });
  assert.equal(empty.status, 204);
  assert.equal(empty.headers.get('cache-control'), 'no-store');
});

test('returns 502 when upstream returns non-SVG content type', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response('<html>error</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  });

  const res = await GET(new Request('http://localhost/api/faceit/flags/es'), {
    params: Promise.resolve({ code: 'es' }),
  });
  assert.equal(res.status, 502);
});

test('returns 503 when orchestrator is unreachable', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('connect ECONNREFUSED');
  });

  const res = await GET(new Request('http://localhost/api/faceit/flags/es'), {
    params: Promise.resolve({ code: 'es' }),
  });
  assert.equal(res.status, 503);
});
