import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEditRequest } from './edit-request.ts';
import { CHANGE_NOT_APPLIED_REASON } from './failure-reason.ts';
import { RealApiClient } from './real.ts';
import { recoveredVideo } from './recovered-renders.ts';
import { DEFAULT_EDIT_CONFIG, DEFAULT_VARIANT, videoFromIntent, type AdmissionFailure, type ReelIntent } from './reel-store.ts';
import type { Video } from './types.ts';

const JOB = '11111111-2222-4333-8444-555555555555';
const OLD = { revision: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', plays: ['seg-013', 'seg-016'] };
const NEW = { revision: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', plays: ['seg-001', 'seg-007'] };
const RENDER_URL = `/api/demos/${JOB}/renders/${DEFAULT_VARIANT}`;

type Render = { revision: string; plays: string[]; createdAt?: string };
type Disk = { renders: Render[]; current: Render; status?: string };
type Seedable = { intents: Map<string, ReelIntent>; reels: Map<string, Video>; driveLatch: Map<string, AdmissionFailure> };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function fakeStudio(disk: Disk): { calls: string[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: string[] = [];
  const edit = buildEditRequest(DEFAULT_EDIT_CONFIG);
  const has = (render: Render): boolean => disk.renders.includes(render);
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url}`);
    if (method === 'GET' && url === `/api/demos/${JOB}/status`) return json({ status: 'done' });
    if (method === 'GET' && url === RENDER_URL) {
      return json({
        status: disk.status ?? 'ready', artifact_prefix: `jobs/${JOB}/renders/${DEFAULT_VARIANT}/revisions/${disk.current.revision}`,
        videos: has(disk.current) ? ['demo-compilation'] : [], covers: ['demo-compilation'], segment_ids: disk.current.plays, edit,
      });
    }
    if (method === 'GET' && url === `${RENDER_URL}/versions`) {
      return json({ versions: disk.renders.map((render) => ({
        revision: render.revision, created_at: render.createdAt ?? '2026-12-22T18:40:00Z', current: render === disk.current,
        videos: ['demo-compilation'], segment_ids: render.plays, edit,
      })) });
    }
    if (method === 'DELETE' && url === `${RENDER_URL}/videos/demo-compilation`) {
      disk.renders = disk.renders.filter((render) => render !== disk.current);
      return new Response(null, { status: 204 });
    }
    if (method === 'DELETE' && url.startsWith(`${RENDER_URL}/versions/`)) {
      const revision = url.slice(`${RENDER_URL}/versions/`.length);
      if (disk.status === 'rendering') return json({ error: 'job has an active render or generate run', code: 'generate_work_active' }, 409);
      if (revision === disk.current.revision) return json({ error: 'the current version stays', code: 'version_current' }, 409);
      disk.renders = disk.renders.filter((render) => render.revision !== revision);
      return json({ deleted: revision });
    }
    return json({ error: `unexpected ${method} ${url}`, code: 'error' }, 500);
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

function seedCard(client: RealApiClient, plays: string[], admissionFailure?: AdmissionFailure): string {
  const intent: ReelIntent = {
    videoId: `${JOB}__${plays.join('_')}`, jobId: JOB, segmentIds: plays, mode: 'clean', variant: DEFAULT_VARIANT,
    editConfig: { ...DEFAULT_EDIT_CONFIG }, title: plays.join(), map: 'de_mirage', score: '13-7', targetName: 'zack', createdAt: 1,
    ...(admissionFailure ? { admissionFailure } : {}),
  };
  const seedable = client as unknown as Seedable;
  seedable.intents.set(intent.videoId, intent);
  seedable.reels.set(intent.videoId, videoFromIntent(intent));
  if (admissionFailure) seedable.driveLatch.set(intent.videoId, admissionFailure);
  return intent.videoId;
}

const mp4 = (render: Render): string => `${RENDER_URL}/videos/demo-compilation?revision=${render.revision}`;

test('the MP4 of an older compilation stays its own after a newer one of the same style renders', async () => {
  const disk: Disk = { renders: [OLD], current: OLD };
  const fake = fakeStudio(disk);
  try {
    const client = new RealApiClient();
    const older = seedCard(client, OLD.plays);
    await client.listVideos();
    disk.renders = [NEW, OLD];
    disk.current = NEW;
    const newer = seedCard(client, NEW.plays);
    await client.listVideos();
    assert.equal((await client.getVideo(older))?.downloadUrl, mp4(OLD));
    assert.equal((await client.getVideo(newer))?.downloadUrl, mp4(NEW));
  } finally { fake.restore(); }
});

test('after a reload an older compilation shows its own render instead of waiting for a change', async () => {
  const refused: AdmissionFailure = { failureReason: CHANGE_NOT_APPLIED_REASON, retryAction: 'record' };
  for (const tc of [
    { name: 'newer one ready' },
    { name: 'newer one rendering', status: 'rendering' },
    { name: 'newer one deleted', renders: [OLD] },
    { name: 'a refused start kept by an earlier version of Studio', refused },
  ]) {
    const fake = fakeStudio({ renders: tc.renders ?? [NEW, OLD], current: NEW, status: tc.status });
    try {
      const client = new RealApiClient();
      const older = seedCard(client, OLD.plays, tc.refused);
      await client.listVideos();
      const card = await client.getVideo(older);
      assert.equal(card?.status, 'ready', tc.name);
      assert.equal(card?.changePending, undefined, tc.name);
      assert.equal(card?.downloadUrl, mp4(OLD), tc.name);
      assert.equal(card?.reviewArtifactPrefix?.endsWith(OLD.revision), true, tc.name);
      assert.deepEqual(fake.calls.filter((call) => call.startsWith('POST')), [], tc.name);
    } finally { fake.restore(); }
  }
});

test('a card with no render of its own asks for the versions once per render on show', async () => {
  const fake = fakeStudio({ renders: [NEW], current: NEW });
  try {
    const client = new RealApiClient();
    const older = seedCard(client, OLD.plays);
    await client.listVideos();
    await client.listVideos();
    assert.equal((await client.getVideo(older))?.changePending, true);
    assert.equal(fake.calls.filter((call) => call === `GET ${RENDER_URL}/versions`).length, 1);
  } finally { fake.restore(); }
});

test('Borrar removes the render of its own card and never the one of another compilation', async () => {
  for (const tc of [
    { name: 'the older card', card: OLD, renders: [NEW, OLD], left: [NEW] },
    { name: 'the newer card', card: NEW, renders: [NEW, OLD], left: [OLD] },
    { name: 'a card with no render of its own', card: OLD, renders: [NEW], left: [NEW] },
  ]) {
    const disk: Disk = { renders: tc.renders, current: NEW };
    const fake = fakeStudio(disk);
    try {
      const client = new RealApiClient();
      const id = seedCard(client, tc.card.plays);
      await client.listVideos();
      await client.deleteVideo(id);
      assert.deepEqual(disk.renders, tc.left, tc.name);
      assert.equal(await client.getVideo(id), null, tc.name);
    } finally { fake.restore(); }
  }
});

test('Borrar while the match renders deletes nothing and keeps the card', async () => {
  const disk: Disk = { renders: [NEW, OLD], current: NEW };
  const fake = fakeStudio(disk);
  try {
    const client = new RealApiClient();
    const older = seedCard(client, OLD.plays);
    await client.listVideos();
    disk.status = 'rendering';
    await assert.rejects(client.deleteVideo(older), /Espera a que termine el montaje/);
    assert.deepEqual(disk.renders, [NEW, OLD]);
    assert.notEqual(await client.getVideo(older), null);
  } finally { fake.restore(); }
});

test('Borrar on the card of the newest render still works while the match renders something else', async () => {
  const disk: Disk = { renders: [NEW, OLD], current: NEW };
  const fake = fakeStudio(disk);
  try {
    const client = new RealApiClient();
    const newer = seedCard(client, NEW.plays);
    await client.listVideos();
    disk.status = 'rendering';
    await client.deleteVideo(newer);
    assert.deepEqual(disk.renders, [OLD]);
  } finally { fake.restore(); }
});

test('Borrar on a card whose plays were rendered again removes the video on show, not an older copy', async () => {
  const again = { revision: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', plays: NEW.plays };
  const disk: Disk = { renders: [NEW], current: NEW };
  const fake = fakeStudio(disk);
  try {
    const client = new RealApiClient();
    const id = seedCard(client, NEW.plays);
    await client.listVideos();
    disk.renders = [again, NEW];
    disk.current = again;
    await client.deleteVideo(id);
    assert.deepEqual(disk.renders, [NEW]);
  } finally { fake.restore(); }
});

test('a card asked for in this session finds its render after a newer one replaced it unseen', async () => {
  const made = { revision: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', plays: OLD.plays, createdAt: '2999-01-01T00:00:00Z' };
  const fake = fakeStudio({ renders: [NEW, made], current: NEW });
  try {
    const client = new RealApiClient();
    const id = seedCard(client, made.plays);
    (client as unknown as { asked: Map<string, number> }).asked.set(id, Date.now());
    await client.listVideos();
    assert.equal((await client.getVideo(id))?.downloadUrl, mp4(made));
    assert.deepEqual(fake.calls.filter((call) => call.startsWith('POST')), []);
  } finally { fake.restore(); }
});

test('a reload keeps a card on its own render while that same render runs again', async () => {
  const running = { revision: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', plays: OLD.plays };
  const fake = fakeStudio({ renders: [running, OLD], current: running, status: 'rendering' });
  try {
    const client = new RealApiClient();
    const id = seedCard(client, OLD.plays);
    await client.listVideos();
    assert.equal((await client.getVideo(id))?.status, 'composing');
  } finally { fake.restore(); }
});

test('deleting one Short of an older batch says to delete the whole card', async () => {
  const fake = fakeStudio({ renders: [NEW, OLD], current: NEW });
  try {
    const client = new RealApiClient();
    const id = seedCard(client, OLD.plays);
    await client.listVideos();
    await assert.rejects(client.deleteLoteShort(id, 'demo-compilation'), /lote anterior/);
    assert.deepEqual(fake.calls.filter((call) => call.startsWith('DELETE')), []);
  } finally { fake.restore(); }
});

test('a recovered Short links the MP4 of the render it was listed from', () => {
  const found = recoveredVideo({ jobId: JOB, status: 'done' }, DEFAULT_VARIANT, {
    status: 'ready', videoName: 'demo-compilation', segmentIds: NEW.plays, editConfig: DEFAULT_EDIT_CONFIG,
    artifactPrefix: `jobs/${JOB}/renders/${DEFAULT_VARIANT}/revisions/${NEW.revision}`,
  }, new Set());
  assert.equal(found?.video.downloadUrl, mp4(NEW));
});
