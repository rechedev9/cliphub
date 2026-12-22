import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { autoShortsFiles } from '../api/auto-shorts.ts';
import { demoTimesChoices, demoTimesUrl, downloadDemoTimes, loteTimesNotice } from './demo-times.ts';

test('the tick export keeps the video revision and skips videos without a demo render', () => {
  assert.equal(
    demoTimesUrl({ downloadUrl: '/api/demos/job-1/renders/short-9x16/videos/seg-001?revision=abc' }),
    '/api/demos/job-1/renders/short-9x16/videos/seg-001/demo-times?revision=abc',
  );
  assert.equal(demoTimesUrl({ downloadUrl: '/api/streams/s/renders/v/videos/clip' }), null);
  assert.equal(demoTimesUrl({}), null);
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

test('a card keeps exporting its own render after a newer video takes the same name', () => {
  const revision = '11111111-1111-4111-8111-111111111111';
  const reviewArtifactPrefix = `jobs/job-1/renders/short-9x16/revisions/${revision}`;
  assert.equal(
    demoTimesUrl({ downloadUrl: `${BASE}/demo-compilation`, reviewArtifactPrefix }),
    `${BASE}/demo-compilation/demo-times?revision=${revision}`,
  );
  const hooks = demoTimesChoices(
    { hookVariants: [{ mode: 'text', name: 'hook-text', url: `${BASE}/hook-text` }], reviewArtifactPrefix },
    { title: 'Ace', loteFiles: [] },
  );
  assert.deepEqual(hooks.map((choice) => choice.url), [`${BASE}/hook-text/demo-times?revision=${revision}`]);
});

test('a card that shows the last render while its own waits offers no times', () => {
  const pending = { downloadUrl: `${BASE}/demo-compilation`, changePending: true as const };
  assert.equal(demoTimesUrl(pending), null);
  const hookVariants = [{ mode: 'text' as const, name: 'hook-text', url: `${BASE}/hook-text` }];
  assert.deepEqual(demoTimesChoices({ ...pending, hookVariants }, { title: 'Ace', loteFiles: [] }), []);
});

test('a lote whose Shorts cannot all be listed says that only the first one is offered', () => {
  const target = { jobId: 'job-1', variant: 'short-9x16', artifactPrefix: 'old' };
  for (const status of ['rendering', 'failed', 'ready']) {
    assert.match(loteTimesNotice(autoShortsFiles({ status, artifact_prefix: 'new', videos: ['seg-001'] }, target)) ?? '', /primer Short/, status);
  }
  assert.equal(loteTimesNotice(autoShortsFiles({ status: 'ready', artifact_prefix: 'old', videos: ['seg-001'] }, target)), null);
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
  for (const copy of ['Tiempos de la demo (JSON)', 'Este vídeo se creó antes', 'No se pudieron exportar', 'El último vídeo de este estilo', 'Studio ya no guarda']) {
    assert.ok(compiled.includes(`__studioText("${copy}`), copy);
  }
});
