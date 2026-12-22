import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closePrompt, readRunningWork, WORK_UNREADABLE, type WorkFetch, markLibraryMove, readMoveBlocker, readOrchestratorWork,
} from './studio-work.ts';

const ORCH = 'http://127.0.0.1:4100';

function serving(jobs: unknown, streams: unknown, seen: string[] = [], cinematics: unknown = { jobs: [] }): WorkFetch {
  return async (url, init) => {
    seen.push(`${url} ${init.headers['X-ClipHub-Token']}`);
    let body = jobs;
    if (url.includes('/api/stream-jobs')) body = streams;
    if (url.includes('/api/cinematic/')) body = cinematics;
    if (body instanceof Error) throw body;
    return { ok: true, json: async () => body };
  };
}

test('the orchestrator jobs say which work a close would cut', async () => {
  const cases: Array<{ jobs: string[]; streams: string[]; want: string | null }> = [
    { jobs: ['done', 'parsed', 'failed'], streams: ['ready', 'rendered'], want: null },
    { jobs: ['composing'], streams: [], want: 'render' },
    { jobs: ['recording', 'composing'], streams: ['acquiring'], want: 'capture' },
    { jobs: ['done'], streams: ['rendering'], want: 'render' },
    { jobs: [], streams: ['acquiring'], want: 'download' },
  ];
  for (const row of cases) {
    const fetch = serving(
      { jobs: row.jobs.map((status) => ({ status })) },
      { jobs: row.streams.map((status) => ({ status })) },
    );
    assert.equal(await readRunningWork({ orchestratorUrl: ORCH, token: 't', fetch }), row.want, JSON.stringify(row));
  }
});

test('a Cinemática being recorded is a capture a close would cut', async () => {
  const fetch = serving({ jobs: [{ status: 'parsed' }] }, { jobs: [] }, [], { videos: [], jobs: [{ status: 'recording' }] });
  assert.equal(await readRunningWork({ orchestratorUrl: ORCH, token: 't', fetch }), 'capture');
});

test('every list is read from the orchestrator with the session token', async () => {
  const seen: string[] = [];
  await readRunningWork({ orchestratorUrl: ORCH, token: 'secret', fetch: serving({ jobs: [] }, { jobs: [] }, seen) });
  assert.deepEqual(seen.sort(), [`${ORCH}/api/cinematic/videos secret`, `${ORCH}/api/jobs?limit=100 secret`, `${ORCH}/api/stream-jobs secret`]);
});

test('a list the orchestrator cannot give makes the reading unknown unless the other list shows work', async () => {
  const failures: string[] = [];
  const work = await readRunningWork({
    orchestratorUrl: ORCH,
    token: 't',
    fetch: serving(new Error('ECONNREFUSED'), { jobs: [{ status: 'rendering' }] }),
    onError: (error) => failures.push(error),
  });
  assert.equal(work, 'render');
  assert.equal(failures.length, 1);
  const none = await readRunningWork({ orchestratorUrl: ORCH, token: 't', fetch: async () => ({ ok: false, json: async () => ({}) }) });
  assert.equal(none, WORK_UNREADABLE);
  const halfIdle = await readRunningWork({ orchestratorUrl: ORCH, token: 't', fetch: serving({ jobs: [] }, new Error('ECONNREFUSED')) });
  assert.equal(halfIdle, WORK_UNREADABLE);
});

test('the question names the work and offers Cancelar first', () => {
  const prompt = closePrompt('render');
  assert.equal(prompt.message, 'Hay un render en marcha. Si cierras, se cancela.');
  assert.deepEqual(prompt.buttons, ['Cancelar', 'Cerrar igualmente']);
  assert.equal(prompt.defaultId, 0);
  assert.equal(prompt.cancelId, 0);
  assert.equal(closePrompt('capture').message, 'Hay una grabación en marcha. Si cierras, se cancela.');
  assert.equal(closePrompt('download').message, 'Hay una descarga en marcha. Si cierras, se cancela.');
});

test('a library move counts as running work, so closing or quitting asks first', async (t) => {
  markLibraryMove(true);
  t.after(() => markLibraryMove(false));
  assert.equal(await readOrchestratorWork(null, () => {}), 'move');
  markLibraryMove(false);
  assert.equal(await readOrchestratorWork(null, () => {}), null);
});

test('a move names what blocks it, starting with an unfinished TeamSpeak recording', async () => {
  const blocked = (busy: string[]) => readMoveBlocker({
    orchestratorUrl: 'http://127.0.0.1:1', token: 'token',
    fetch: async () => ({ ok: true, json: async () => ({ workers: { busy } }) }),
  });
  assert.match(await blocked(['scan', 'voice_recording']) ?? '', /grabación de voz de TeamSpeak sin terminar/);
  for (const kind of ['scan', 'voice', 'transcription']) assert.match(await blocked([kind]) ?? '', /en marcha/);
});
