import assert from 'node:assert/strict';
import test from 'node:test';
import { RealApiClient } from './real.ts';
import { DEFAULT_EDIT_CONFIG, DEFAULT_VARIANT, type ReelIntent } from './reel-store.ts';
import { recoveredVideo, type RecoveredVideo } from './recovered-renders.ts';
import type { Video } from './types.ts';

const JOB = '11111111-2222-4333-8444-555555555555';
const RENDER_URL = `/api/demos/${JOB}/renders/${DEFAULT_VARIANT}`;
const LOTE = ['seg-001', 'seg-004', 'seg-007'];
const LOTE_ID = `${JOB}__auto__${LOTE.join('_')}`;

type Seedable = { intents: Map<string, ReelIntent>; reels: Map<string, Video>; recovered: Map<string, RecoveredVideo> };
type Disk = { videos: string[]; segmentIds: string[]; separateShorts: boolean; status?: string; undocumented?: boolean };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function seedIntent(client: RealApiClient, options: { id: string; segmentIds: string[]; separateShorts: boolean; title?: string }): void {
  const intent: ReelIntent = {
    videoId: options.id,
    jobId: JOB,
    segmentIds: options.segmentIds,
    mode: 'clean',
    variant: DEFAULT_VARIANT,
    editConfig: { ...DEFAULT_EDIT_CONFIG, separateShorts: options.separateShorts },
    title: options.title ?? 'Test reel',
    map: 'de_mirage',
    score: '13-7',
    createdAt: Date.now(),
  };
  const seedable = client as unknown as Seedable;
  seedable.intents.set(intent.videoId, intent);
  seedable.reels.set(intent.videoId, {
    id: intent.videoId,
    jobId: JOB,
    title: intent.title,
    map: intent.map,
    score: intent.score,
    mode: intent.mode,
    variant: intent.variant,
    editConfig: intent.editConfig,
    status: 'ready',
    createdAt: intent.createdAt,
  });
}

function diskFetch(disk: Disk): { deletes: string[]; restore: () => void } {
  const original = globalThis.fetch;
  const deletes: string[] = [];
  const prefix = `${RENDER_URL}/videos/`;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && (url === RENDER_URL || url.startsWith('/api/demos/batch-status?'))) {
      const edit = {
        format: 'short-9x16', kill_effect: 'punch-in', transition: 'flash', cover_strategy: 'generated-gameplay',
        intro: false, outro: false, hook_text: false, kill_counter: false, separate_shorts: disk.separateShorts,
      };
      const render = { status: disk.status ?? 'ready', videos: disk.videos, ...(disk.undocumented ? {} : { segment_ids: disk.segmentIds, edit }) };
      return url === RENDER_URL ? json(render) : json({ items: [{ job_id: JOB, variant: DEFAULT_VARIANT, job: { status: 'done' }, render }] });
    }
    if (method === 'GET' && url === '/api/demos/jobs') return json({ jobs: [] });
    if (method === 'GET' && url === '/api/imported-videos') return json({ items: [] });
    if (method === 'GET' && url.endsWith('/plan')) return json({});
    if (method === 'DELETE' && url.startsWith(prefix)) {
      const name = url.slice(prefix.length);
      deletes.push(name);
      disk.videos = disk.videos.filter((video) => video !== name);
      return new Response(null, { status: 204 });
    }
    return json({ error: `unexpected ${method} ${url}`, code: 'error' }, 500);
  }) as typeof globalThis.fetch;
  return { deletes, restore: () => { globalThis.fetch = original; } };
}

function recoveredOnReload(disk: Disk): RecoveredVideo | null {
  const render = {
    status: 'ready',
    videoName: disk.videos[0],
    videoNames: disk.videos,
    segmentIds: disk.segmentIds,
    editConfig: { ...DEFAULT_EDIT_CONFIG, separateShorts: disk.separateShorts },
  };
  return recoveredVideo({ jobId: JOB, status: 'done' }, DEFAULT_VARIANT, render, new Set());
}

test('Borrar on a lote card deletes every Short of the lote and it does not come back on reload', async () => {
  const disk: Disk = { videos: [...LOTE], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true });
    await client.deleteVideo(LOTE_ID);
    assert.deepEqual([...fake.deletes].sort(), LOTE);
    assert.equal((client as unknown as Seedable).intents.has(LOTE_ID), false);
    assert.equal(recoveredOnReload(disk), null);
  } finally { fake.restore(); }
});

test('Borrar on a recovered lote card deletes every Short of the lote', async () => {
  const disk: Disk = { videos: [...LOTE], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const recovered = recoveredOnReload(disk);
    assert.ok(recovered);
    const client = new RealApiClient();
    (client as unknown as Seedable).recovered.set(recovered.video.id, recovered);
    await client.deleteVideo(recovered.video.id);
    assert.deepEqual([...fake.deletes].sort(), LOTE);
    assert.equal(recoveredOnReload(disk), null);
  } finally { fake.restore(); }
});

test('Borrar on a lote leaves the render alone when the style now holds another video', async () => {
  const disk: Disk = { videos: ['seg-009'], segmentIds: ['seg-009'], separateShorts: false };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true });
    await client.deleteVideo(LOTE_ID);
    assert.deepEqual(fake.deletes, []);
    assert.deepEqual(disk.videos, ['seg-009']);
    assert.equal((client as unknown as Seedable).intents.has(LOTE_ID), false);
  } finally { fake.restore(); }
});

test('Borrar on a Short that is not part of a lote deletes only its video', async () => {
  const disk: Disk = { videos: ['seg-002'], segmentIds: ['seg-002'], separateShorts: false };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: `${JOB}__seg-002`, segmentIds: ['seg-002'], separateShorts: false });
    await client.deleteVideo(`${JOB}__seg-002`);
    assert.deepEqual(fake.deletes, ['seg-002']);
    assert.equal((client as unknown as Seedable).intents.has(`${JOB}__seg-002`), false);
  } finally { fake.restore(); }
});

const LOTE_TITLE = 'Auto-Shorts: 3 Shorts - Viral';

test('after reload an older Short cannot play or delete the current selection', async () => {
  const disk: Disk = { videos: ['seg-002'], segmentIds: ['seg-002'], separateShorts: false };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    const old = `${JOB}__seg-001`;
    const current = `${JOB}__seg-002`;
    seedIntent(client, { id: old, segmentIds: ['seg-001'], separateShorts: false });
    seedIntent(client, { id: current, segmentIds: ['seg-002'], separateShorts: false });
    const cards = await client.listVideos();
    assert.equal(cards.find((card) => card.id === old)?.downloadUrl, undefined);
    assert.equal(cards.find((card) => card.id === current)?.downloadUrl, `${RENDER_URL}/videos/seg-002`);
    await client.deleteVideo(old);
    assert.deepEqual(fake.deletes, []);
    assert.deepEqual(disk.videos, ['seg-002']);
    assert.ok(await client.getVideo(current));
    await client.deleteVideo(current);
    assert.deepEqual(fake.deletes, ['seg-002']);
  } finally { fake.restore(); }
});

test('deleting a single Short leaves a newer batch with the same selection intact', async () => {
  const disk: Disk = { videos: [...LOTE], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    const id = `${JOB}__${LOTE.join('_')}`;
    seedIntent(client, { id, segmentIds: LOTE, separateShorts: false });
    await client.deleteVideo(id);
    assert.deepEqual(fake.deletes, []);
  } finally { fake.restore(); }
});

test('Borrar while the style renders removes the card and leaves the files alone', async () => {
  for (const status of ['queued', 'rendering']) {
    const disk: Disk = { videos: ['seg-002'], segmentIds: ['seg-002'], separateShorts: false, status };
    const fake = diskFetch(disk);
    try {
      const client = new RealApiClient();
      for (const segment of ['seg-001', 'seg-002']) {
        const id = `${JOB}__${segment}`;
        seedIntent(client, { id, segmentIds: [segment], separateShorts: false });
        await client.deleteVideo(id);
        assert.equal(await client.getVideo(id), null);
      }
      assert.deepEqual(fake.deletes, []);
    } finally { fake.restore(); }
  }
});

test('a render from before edit documents is deleted only by the one card that can own it', async () => {
  for (const shared of [false, true]) {
    const disk: Disk = { videos: ['seg-001'], segmentIds: [], separateShorts: false, undocumented: true };
    const fake = diskFetch(disk);
    try {
      const client = new RealApiClient();
      seedIntent(client, { id: `${JOB}__seg-001`, segmentIds: ['seg-001'], separateShorts: false });
      if (shared) seedIntent(client, { id: `${JOB}__seg-002`, segmentIds: ['seg-002'], separateShorts: false });
      await client.deleteVideo(`${JOB}__seg-001`);
      assert.deepEqual(fake.deletes, shared ? [] : ['seg-001']);
    } finally { fake.restore(); }
  }
});

test('Borrar on one Short of a lote deletes only that Short and the card counts the ones left', async () => {
  const disk: Disk = { videos: [...LOTE], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true, title: LOTE_TITLE });
    await client.deleteLoteShort(LOTE_ID, 'seg-001');
    assert.deepEqual(fake.deletes, ['seg-001']);
    const card = await client.getVideo(LOTE_ID);
    assert.equal(card?.title, 'Auto-Shorts: 2 Shorts - Viral');
    assert.equal(card?.downloadUrl, `${RENDER_URL}/videos/seg-004`);
    assert.equal(recoveredOnReload(disk)?.video.title.startsWith('Auto-Shorts: 2 Shorts'), true);
  } finally { fake.restore(); }
});

test('Borrar on the last Short of a lote removes its card and it does not come back on reload', async () => {
  const disk: Disk = { videos: ['seg-007'], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true, title: 'Auto-Shorts: 1 Short - Viral' });
    await client.deleteLoteShort(LOTE_ID, 'seg-007');
    assert.deepEqual(fake.deletes, ['seg-007']);
    assert.equal(await client.getVideo(LOTE_ID), null);
    assert.equal((client as unknown as Seedable).intents.has(LOTE_ID), false);
    assert.equal(recoveredOnReload(disk), null);
  } finally { fake.restore(); }
});

test('Borrar on one Short of a recovered lote keeps the card with the ones left, and the last one removes it', async () => {
  const disk: Disk = { videos: ['seg-001', 'seg-004'], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const recovered = recoveredOnReload(disk);
    assert.ok(recovered);
    const client = new RealApiClient();
    (client as unknown as Seedable).recovered.set(recovered.video.id, recovered);
    await client.deleteLoteShort(LOTE_ID, 'seg-004');
    const card = await client.getVideo(LOTE_ID);
    assert.equal(card?.title.startsWith('Auto-Shorts: 1 Short -'), true);
    assert.equal(card?.downloadUrl, `${RENDER_URL}/videos/seg-001`);
    await client.deleteLoteShort(LOTE_ID, 'seg-001');
    assert.deepEqual(fake.deletes, ['seg-004', 'seg-001']);
    assert.equal(await client.getVideo(LOTE_ID), null);
    assert.equal(recoveredOnReload(disk), null);
  } finally { fake.restore(); }
});

test('Borrar on a Short that already left the lote deletes nothing and keeps the card', async () => {
  const disk: Disk = { videos: ['seg-004'], segmentIds: LOTE, separateShorts: true };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true, title: 'Auto-Shorts: 1 Short - Viral' });
    await client.deleteLoteShort(LOTE_ID, 'seg-001');
    assert.deepEqual(fake.deletes, []);
    assert.equal((await client.getVideo(LOTE_ID))?.title, 'Auto-Shorts: 1 Short - Viral');
  } finally { fake.restore(); }
});

test('Borrar on a lote card while the lote renders again deletes nothing, keeps the card and fails', async () => {
  const disk: Disk = { videos: [...LOTE], segmentIds: LOTE, separateShorts: true, status: 'rendering' };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true, title: LOTE_TITLE });
    await assert.rejects(client.deleteVideo(LOTE_ID));
    assert.deepEqual(fake.deletes, []);
    assert.equal((client as unknown as Seedable).intents.has(LOTE_ID), true);
  } finally { fake.restore(); }
});

test('Borrar on one Short of a lote while the lote renders again deletes nothing and fails', async () => {
  const disk: Disk = { videos: [...LOTE], segmentIds: LOTE, separateShorts: true, status: 'queued' };
  const fake = diskFetch(disk);
  try {
    const client = new RealApiClient();
    seedIntent(client, { id: LOTE_ID, segmentIds: LOTE, separateShorts: true, title: LOTE_TITLE });
    await assert.rejects(client.deleteLoteShort(LOTE_ID, 'seg-004'));
    assert.deepEqual(fake.deletes, []);
    assert.equal((await client.getVideo(LOTE_ID))?.title, LOTE_TITLE);
  } finally { fake.restore(); }
});
