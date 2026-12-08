import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { GET } from './route.ts';

const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;

afterEach(() => {
  if (realEdition === undefined) delete process.env.NEXT_PUBLIC_CLIPHUB_EDITION;
  else process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
});

test('events route rejects web edition and cross-site requests', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  const webRes = await GET(
    new Request('http://127.0.0.1:3000/api/events', {
      headers: { host: '127.0.0.1:3000' },
    }),
  );
  assert.equal(webRes.status, 404);

  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  const crossSiteRes = await GET(
    new Request('http://127.0.0.1:3000/api/events', {
      headers: {
        host: '127.0.0.1:3000',
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      },
    }),
  );
  assert.equal(crossSiteRes.status, 403);
});

test('events route streams SSE from the orchestrator in desktop edition', async (t) => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('event: connected\ndata: {"topic":"connected"}\n\n'));
      controller.close();
    },
  });
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    assert.ok(url.endsWith('/api/events'));
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('accept'), 'text/event-stream');
    return new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    });
  });

  const res = await GET(
    new Request('http://127.0.0.1:3000/api/events', {
      headers: {
        host: '127.0.0.1:3000',
        origin: 'http://127.0.0.1:3000',
        'sec-fetch-site': 'same-origin',
      },
    }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-cache, no-transform');
  assert.equal(await res.text(), 'event: connected\ndata: {"topic":"connected"}\n\n');
});
