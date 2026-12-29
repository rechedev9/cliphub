import { strict as assert } from 'node:assert';
import test, { beforeEach } from 'node:test';
import type { Video } from './api/types.ts';
import {
  collectShellJobs,
  failedVideoCountLabel,
  failedVideos,
  publishShellJobs,
  resetShellActivity,
  serverShellActivitySnapshot,
  shellActivityIsStale,
  shellActivitySnapshot,
  subscribeToShellActivity,
} from './shell-activity.ts';

function reel(overrides: Partial<Video> & Pick<Video, 'id' | 'status'>): Video {
  return {
    title: `reel ${overrides.id}`,
    map: 'de_mirage',
    score: '16-14',
    mode: 'clean',
    createdAt: 1000,
    ...overrides,
  };
}

/** Reel-only push, the shape the shell monitor uses when only videos are known. */
function publishReels(videos: readonly Video[], now: number): void {
  publishShellJobs(collectShellJobs({ videos }), now);
}

beforeEach(() => {
  resetShellActivity();
});

test('terminal reels never reach the shell', () => {
  publishReels([reel({ id: 'a', status: 'ready' }), reel({ id: 'b', status: 'failed' })], 10);
  const snapshot = shellActivitySnapshot();
  assert.deepEqual(snapshot.jobs, []);
  assert.equal(snapshot.capturing, false);
});

test('a queued reel is activity but not GPU contention', () => {
  publishReels([reel({ id: 'a', status: 'queued' })], 10);
  const snapshot = shellActivitySnapshot();
  assert.equal(snapshot.jobs.length, 1);
  assert.equal(snapshot.capturing, false);
});

test('recording and composing both mark the GPU busy', () => {
  publishReels([reel({ id: 'a', status: 'recording' })], 10);
  assert.equal(shellActivitySnapshot().capturing, true);
  publishReels([reel({ id: 'a', status: 'composing' })], 20);
  assert.equal(shellActivitySnapshot().capturing, true);
});

test('jobs are ordered most-advanced first, then oldest first', () => {
  publishReels(
    [
      reel({ id: 'queued', status: 'queued', createdAt: 1 }),
      reel({ id: 'composing', status: 'composing', createdAt: 2 }),
      reel({ id: 'new-recording', status: 'recording', createdAt: 9 }),
      reel({ id: 'old-recording', status: 'recording', createdAt: 3 }),
    ],
    10,
  );
  assert.deepEqual(
    shellActivitySnapshot().jobs.map((job) => job.id),
    ['old-recording', 'new-recording', 'composing', 'queued'],
  );
});

test('capture progress is carried for recording and composing, never for queued', () => {
  publishReels(
    [
      reel({ id: 'a', status: 'recording', captureProgress: { done: 3, total: 8, percent: 41 } }),
      // Composing's captureProgress is the render percent (done/total 100/percent
      // from internal/httpapi/progress.go), not a stale capture segment count.
      reel({ id: 'b', status: 'composing', captureProgress: { done: 72, total: 100, percent: 72 } }),
      reel({ id: 'c', status: 'queued' }),
    ],
    10,
  );
  const [recording, composing, queued] = shellActivitySnapshot().jobs;
  assert.deepEqual(recording?.progress, { done: 3, total: 8, percent: 41 });
  assert.deepEqual(composing?.progress, { done: 72, total: 100, percent: 72 });
  assert.equal(queued?.progress, null);
});

test('a live percent change wakes subscribers even when the clip count does not', () => {
  let notifications = 0;
  const unsubscribe = subscribeToShellActivity(() => {
    notifications += 1;
  });

  publishReels(
    [reel({ id: 'a', status: 'recording', captureProgress: { done: 3, total: 4, percent: 75 } })],
    10,
  );
  publishReels(
    [reel({ id: 'a', status: 'recording', captureProgress: { done: 3, total: 4, percent: 82 } })],
    20,
  );
  assert.equal(notifications, 2);
  assert.equal(shellActivitySnapshot().jobs[0]?.progress?.percent, 82);

  unsubscribe();
});

test('a zero-segment capture reports no progress instead of dividing by zero', () => {
  const cases: Array<Pick<Video, 'status'>> = [{ status: 'recording' }, { status: 'composing' }];
  for (const { status } of cases) {
    resetShellActivity();
    publishReels([reel({ id: 'a', status, captureProgress: { done: 0, total: 0 } })], 10);
    assert.equal(shellActivitySnapshot().jobs[0]?.progress, null, status);
  }
});

test('render phase changes reach the shell even at the same percent', () => {
  let notifications = 0;
  const unsubscribe = subscribeToShellActivity(() => { notifications += 1; });
  for (const [i, stage] of ['Analizando audio final', 'Ajustando audio final (1/3)'].entries()) {
    publishReels([reel({ id: 'a', status: 'composing', captureProgress: { done: 78, total: 100, percent: 78, stage } })], i + 1);
  }
  assert.equal(notifications, 2);
  assert.equal(shellActivitySnapshot().jobs[0]?.progress?.stage, 'Ajustando audio final (1/3)');
  unsubscribe();
});

test('an unchanged payload refreshes freshness without waking subscribers', () => {
  let notifications = 0;
  const unsubscribe = subscribeToShellActivity(() => {
    notifications += 1;
  });

  publishReels([reel({ id: 'a', status: 'recording' })], 1000);
  assert.equal(notifications, 1);

  publishReels([reel({ id: 'a', status: 'recording' })], 2500);
  assert.equal(notifications, 1);
  assert.equal(shellActivitySnapshot().publishedAt, 2500);

  publishReels([reel({ id: 'a', status: 'composing' })], 3000);
  assert.equal(notifications, 2);

  unsubscribe();
  publishReels([], 4000);
  assert.equal(notifications, 2);
});

test('freshness expires so the shell resumes polling when a page stops pushing', () => {
  publishReels([reel({ id: 'a', status: 'recording' })], 10_000);
  assert.equal(shellActivityIsStale(11_000), false);
  assert.equal(shellActivityIsStale(14_000), true);
});

test('nothing has ever published before the first push', () => {
  assert.equal(shellActivityIsStale(0), true);
  const empty = { jobs: [], capturing: false, publishedAt: 0, progressSince: new Map() };
  assert.deepEqual(serverShellActivitySnapshot(), empty);
  assert.deepEqual(shellActivitySnapshot(), empty);
});

test('collectShellJobs merges parsing partidas and stream jobs with reels', () => {
  const jobs = collectShellJobs({
    videos: [reel({ id: 'a', status: 'queued' })],
    matches: [
      { id: 'm1', map: 'de_nuke', score: '', playedAt: '2026-09-01T00:00:00Z', stats: { kills: 0, deaths: 0, assists: 0, mvps: 0, kd: 0 }, decentPlays: 0, status: 'parsing', player: 'ropz' },
      { id: 'm2', map: 'de_nuke', score: '', playedAt: '2026-09-01T00:00:00Z', stats: { kills: 0, deaths: 0, assists: 0, mvps: 0, kd: 0 }, decentPlays: 0, status: 'parsed' },
    ],
    streams: [
      { id: 's1', status: 'acquiring', created_at: '2026-09-01T00:00:00Z' },
      { id: 's2', status: 'rendered', created_at: '2026-09-01T00:00:00Z' },
    ],
  });
  publishShellJobs(jobs, 10);
  const snapshot = shellActivitySnapshot();
  assert.deepEqual(
    snapshot.jobs.map((job) => [job.kind, job.stage]),
    [
      ['stream', 'acquiring'],
      ['parse', 'parsing'],
      ['reel', 'queued'],
    ],
  );
  assert.equal(snapshot.jobs[1]?.title, 'Nuke · ropz');
  assert.equal(snapshot.jobs[1]?.href, '/shorts');
  assert.equal(snapshot.jobs[0]?.href, '/streams/s1');
  assert.equal(snapshot.capturing, false);
});

test('a rendering stream job carries its encode percent and clip into the pill', () => {
  const jobs = collectShellJobs({
    videos: [],
    streams: [
      {
        id: 's1',
        status: 'rendering',
        created_at: '2026-09-01T00:00:00Z',
        render_progress: { variant: 'streamer-fullframe-nocam', percent: 41.6, clip: 2, clips: 4 },
      },
      { id: 's2', status: 'rendering', created_at: '2026-09-01T00:00:00Z' },
    ],
  });
  assert.deepEqual(
    jobs.map((job) => job.progress),
    [{ done: 1, total: 4, percent: 42, stage: 'Short 2 de 4' }, null],
  );
});

test('the shell remembers since when each job has shown the same progress', () => {
  const capture = reel({ id: 'a', status: 'recording', captureProgress: { done: 2, total: 9 } });
  publishReels([capture], 1000);
  publishReels([capture], 5000);
  assert.equal(shellActivitySnapshot().progressSince.get('a'), 1000);
  publishReels([{ ...capture, captureProgress: { done: 3, total: 9 } }], 9000);
  assert.equal(shellActivitySnapshot().progressSince.get('a'), 9000);
});

test('a reel and a scan name the job that Cancelar stops', () => {
  const jobs = collectShellJobs({
    videos: [reel({ id: 'v1', status: 'composing', jobId: 'j1', variant: 'short-9x16' })],
    matches: [{ id: 'j2', map: 'de_mirage', score: '', playedAt: '', stats: { kills: 0, deaths: 0, adr: 0, hsPct: 0, rating: 0 }, decentPlays: 0, status: 'scanning' } as never],
  });
  assert.deepEqual(jobs.map((job) => job.cancel), [{ jobId: 'j1' }, { jobId: 'j2' }]);
});

test('a rendering stream names the stream that Cancelar stops', () => {
  const jobs = collectShellJobs({
    videos: [],
    streams: [
      { id: 's1', status: 'rendering', created_at: '2026-09-01T00:00:00Z' },
      { id: 's2', status: 'acquiring', created_at: '2026-09-01T00:00:00Z' },
    ],
  });
  assert.deepEqual(jobs.map((job) => job.cancel), [{ jobId: 's1', kind: 'stream' }, undefined]);
});

test('failed videos are the ones the sidebar counter counts, with the right plural', () => {
  const videos = [
    reel({ id: 'ready', status: 'ready' }),
    reel({ id: 'failed', status: 'failed', failureReason: 'boom' }),
    reel({ id: 'working', status: 'composing' }),
  ];
  assert.deepEqual(failedVideos(videos).map((video) => video.id), ['failed']);
  assert.equal(failedVideoCountLabel(1), '1 vídeo con error');
  assert.equal(failedVideoCountLabel(2), '2 vídeos con error');
});
