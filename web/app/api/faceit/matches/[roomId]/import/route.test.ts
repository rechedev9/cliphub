import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { POST } from './route.ts';

const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;
const realCapability = process.env.CLIPHUB_PROXY_MUTATION_CAPABILITY;
const realFetch = globalThis.fetch;

afterEach(() => {
  if (realEdition === undefined) delete process.env.NEXT_PUBLIC_CLIPHUB_EDITION;
  else process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
  if (realCapability === undefined) delete process.env.CLIPHUB_PROXY_MUTATION_CAPABILITY;
  else process.env.CLIPHUB_PROXY_MUTATION_CAPABILITY = realCapability;
  globalThis.fetch = realFetch;
});

function desktopRequest(roomId: string, headers: Record<string, string> = {}): Promise<Response> {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  process.env.CLIPHUB_PROXY_MUTATION_CAPABILITY = 'cap';
  return POST(
    new Request('http://127.0.0.1:3000/api/faceit/matches/1-abc/import', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3000',
        origin: 'http://127.0.0.1:3000',
        'sec-fetch-site': 'same-origin',
        cookie: 'cliphub_proxy_capability=cap',
        ...headers,
      },
    }),
    { params: Promise.resolve({ roomId }) },
  );
}

test('faceit demo import route rejects the web edition and cross-site requests', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  const webRes = await POST(
    new Request('http://127.0.0.1:3000/api/faceit/matches/1-abc/import', { method: 'POST' }),
    { params: Promise.resolve({ roomId: '1-abc' }) },
  );
  assert.equal(webRes.status, 404);

  const crossSiteRes = await desktopRequest('1-abc', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSiteRes.status, 403);
});

test('faceit demo import route rejects invalid room ids before the orchestrator', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response());
  for (const roomId of ['../bad', 'bad id', '']) {
    const res = await desktopRequest(roomId);
    assert.equal(res.status, 400, roomId);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
});

test('faceit demo import route forwards the created job and missing demo code', async (t) => {
  let seen = '';
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/faceit/matches/1-abc/import') && init?.method === 'POST') {
      seen = url;
      return Response.json(
        { id: '11111111-1111-4111-8111-111111111111', status: 'queued', job_id: '11111111-1111-4111-8111-111111111111' },
        { status: 201 },
      );
    }
    if (url.endsWith('/api/faceit/matches/1-missing/import')) {
      return Response.json({ code: 'faceit_demo_not_in_downloads', error: 'missing demo' }, { status: 409 });
    }
    return Response.json({ error: 'unexpected' }, { status: 500 });
  });
  const res = await desktopRequest('1-abc');
  assert.equal(res.status, 201);
  assert.ok(seen.endsWith('/api/faceit/matches/1-abc/import'));
  assert.deepEqual(await res.json(), { id: '11111111-1111-4111-8111-111111111111', status: 'queued' });

  const missing = await desktopRequest('1-missing');
  assert.equal(missing.status, 409);
  assert.deepEqual(await missing.json(), { code: 'faceit_demo_not_in_downloads', error: 'missing demo' });
});
