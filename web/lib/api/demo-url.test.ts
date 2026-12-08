import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DemoUrlImportError, importDemoByUrl, validateDemoImportUrl } from './demo-url.ts';
import { EditionApiError } from './edition-fetch.ts';

const realFetch = globalThis.fetch;
const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
});

test('validateDemoImportUrl requires public-form HTTPS URL without control characters', () => {
  assert.deepEqual(validateDemoImportUrl(' https://demos.example/match.dem.zst '), {
    ok: true,
    url: 'https://demos.example/match.dem.zst',
  });
  for (const bad of ['', 'http://demos.example/match.dem', 'javascript:alert(1)', 'https://demos.example/a\nb.dem']) {
    assert.equal(validateDemoImportUrl(bad).ok, false, bad);
  }
});

test('importDemoByUrl calls /api/demos/import-url in desktop edition and refuses web edition', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  await assert.rejects(
    importDemoByUrl({ url: 'https://demos.example/match.dem' }),
    EditionApiError,
  );

  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  let seenUrl = '';
  let seenBody = '';
  globalThis.fetch = async (input, init) => {
    seenUrl = String(input);
    seenBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ id: 'job-1', status: 'queued', file_name: 'match.dem' }), { status: 201 });
  };

  const result = await importDemoByUrl({ url: 'https://demos.example/match.dem' });
  assert.equal(seenUrl, '/api/demos/import-url');
  assert.equal(seenBody, '{"url":"https://demos.example/match.dem"}');
  assert.deepEqual(result, { id: 'job-1', status: 'queued', fileName: 'match.dem' });

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: 'demo_url_blocked', error: 'blocked' }), { status: 400 });
  await assert.rejects(
    importDemoByUrl({ url: 'https://demos.example/match.dem' }),
    (err: unknown) => err instanceof DemoUrlImportError && err.code === 'demo_url_blocked',
  );
});
