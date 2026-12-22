import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { demoTimesChoices, demoTimesUrl, downloadDemoTimes } from './demo-times.ts';

test('the tick export keeps the video revision and skips videos without a demo render', () => {
  assert.equal(
    demoTimesUrl('/api/demos/job-1/renders/short-9x16/videos/seg-001?revision=abc'),
    '/api/demos/job-1/renders/short-9x16/videos/seg-001/demo-times?revision=abc',
  );
  assert.equal(demoTimesUrl('/api/streams/s/renders/v/videos/clip'), null);
  assert.equal(demoTimesUrl(undefined), null);
});

const BASE = '/api/demos/job-1/renders/short-9x16/videos';

test('a card with several videos offers the times of each one under its own file name', () => {
  const hooks = demoTimesChoices(
    {
      downloadUrl: `${BASE}/hook-best_kill?revision=abc`,
      hookVariants: [
        { mode: 'best_kill', name: 'hook-best_kill', url: `${BASE}/hook-best_kill?revision=abc` },
        { mode: 'text', name: 'hook-text', url: `${BASE}/hook-text?revision=abc` },
      ],
    },
    { title: 'Ace', loteFiles: [] },
  );
  assert.deepEqual(hooks.map((choice) => choice.url), [
    `${BASE}/hook-best_kill/demo-times?revision=abc`,
    `${BASE}/hook-text/demo-times?revision=abc`,
  ]);
  assert.equal(new Set(hooks.map((choice) => choice.fileTitle)).size, 2);

  const lote = demoTimesChoices(
    { downloadUrl: `${BASE}/seg-001`, editConfig: { separateShorts: true } },
    { title: 'Ace', loteFiles: [{ name: 'seg-001', url: `${BASE}/seg-001` }, { name: 'seg-004', url: `${BASE}/seg-004` }] },
  );
  assert.deepEqual(lote.map((choice) => [choice.fileTitle, choice.url]), [
    ['Ace Short 1', `${BASE}/seg-001/demo-times`],
    ['Ace Short 2', `${BASE}/seg-004/demo-times`],
  ]);

  const replaced = demoTimesChoices({ downloadUrl: `${BASE}/seg-001`, editConfig: { separateShorts: true } }, { title: 'Ace', loteFiles: [] });
  assert.deepEqual(replaced.map((choice) => choice.url), [`${BASE}/seg-001/demo-times`]);
});

test('only a video without saved ticks is told to render again', async (t) => {
  const answer = (status: number, code: string) =>
    t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ code }), { status }));
  answer(409, 'demo_times_unavailable');
  assert.match((await downloadDemoTimes(`${BASE}/seg-001/demo-times`, 'Ace')) ?? '', /Vuelve a generarlo/);
  answer(409, '');
  assert.match((await downloadDemoTimes(`${BASE}/seg-001/demo-times`, 'Ace')) ?? '', /No se pudieron exportar/);
});

test('the desktop build translates the menu label and both messages', async () => {
  const script = new URL('../../scripts/studio-language.mjs', import.meta.url);
  const { default: transform } = await import(script.href);
  const source = new URL('./demo-times.ts', import.meta.url);
  const context = { resourcePath: fileURLToPath(source), _compilation: {}, addDependency() {}, addContextDependency() {} };
  const compiled: string = transform.call(context, readFileSync(source, 'utf8'));
  for (const copy of ['Tiempos de la demo (JSON)', 'Este vídeo se creó antes', 'No se pudieron exportar']) {
    assert.ok(compiled.includes(`__studioText("${copy}`), copy);
  }
});
