import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StreamJob } from '../../lib/api/streams.ts';
import type { CaptureReadiness, Match, Video } from '../../lib/api/types.ts';
import type { ShellJob } from '../../lib/shell-activity.ts';
import {
  INITIAL_DOM_ACTIVITY_STATE,
  applyActivityInvalidations,
  computeActivityCounts,
  deriveStudioSystemReadiness,
  diffActivityTransitions,
  isStudioActivityQueryEnabled,
  resolveActivityPollInterval,
  STUDIO_POLL_INTERVALS,
  type ActivitySnapshot,
} from '../../lib/studio-query/activity.ts';
import { createStudioQueryClient } from '../../lib/studio-query/query-client.ts';
import { studioQueryKeys } from '../../lib/studio-query/query-keys.ts';

function makeMatch(overrides: Partial<Match> = {}): Match {
  return {
    id: 'job-1',
    map: 'de_mirage',
    score: '13-9',
    playedAt: '2026-12-06T10:00:00Z',
    stats: { kills: 20, deaths: 12, assists: 5, mvps: 3, kd: 1.67 },
    decentPlays: 4,
    status: 'parsed',
    ...overrides,
  };
}

function makeVideo(overrides: Partial<Video> = {}): Video {
  return {
    id: 'video-1',
    jobId: 'job-1',
    title: '4K Mirage',
    map: 'de_mirage',
    score: '13-9',
    mode: 'music',
    status: 'composing',
    createdAt: 1000,
    ...overrides,
  };
}

function makeStream(overrides: Partial<StreamJob> = {}): StreamJob {
  return {
    id: 'stream-1',
    status: 'rendering',
    created_at: '2026-12-06T10:00:00Z',
    ...overrides,
  };
}

test('resolveActivityPollInterval selects 1500ms active, 4000ms capture-active, 15000ms idle, and false when hidden or inactive', () => {
  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: false,
      windowActivity: 'active',
      captureActiveAttr: false,
      hasActiveJobs: true,
    }),
    STUDIO_POLL_INTERVALS.activeMs,
  );

  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: false,
      windowActivity: 'active',
      captureActiveAttr: true,
      hasActiveJobs: true,
    }),
    STUDIO_POLL_INTERVALS.captureActiveMs,
  );

  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: false,
      windowActivity: 'active',
      captureActiveAttr: true,
      hasActiveJobs: false,
    }),
    STUDIO_POLL_INTERVALS.captureActiveMs,
  );

  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: false,
      windowActivity: 'active',
      captureActiveAttr: false,
      hasActiveJobs: false,
    }),
    STUDIO_POLL_INTERVALS.idleMs,
  );

  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: true,
      windowActivity: 'active',
      captureActiveAttr: false,
      hasActiveJobs: true,
    }),
    false,
  );

  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: false,
      windowActivity: 'inactive',
      captureActiveAttr: true,
      hasActiveJobs: true,
    }),
    false,
  );

  assert.equal(
    resolveActivityPollInterval({
      isDocumentHidden: false,
      windowActivity: 'active',
      captureActiveAttr: true,
      hasActiveJobs: true,
      sseConnected: true,
    }),
    STUDIO_POLL_INTERVALS.sseFallbackMs,
  );
});

test('diffActivityTransitions returns empty plan on first snapshot and unchanged snapshots', () => {
  const snap: ActivitySnapshot = {
    matches: [makeMatch()],
    videos: [makeVideo({ status: 'ready', downloadUrl: '/api/v.mp4' })],
    streams: [makeStream({ status: 'ready' })],
  };

  const initial = diffActivityTransitions(null, snap);
  assert.equal(initial.invalidateVideos, false);
  assert.equal(initial.invalidateDemos, false);
  assert.equal(initial.invalidateStreams, false);

  const same = diffActivityTransitions(snap, snap);
  assert.equal(same.invalidateVideos, false);
  assert.equal(same.invalidateDemos, false);
  assert.equal(same.invalidateStreams, false);
  assert.equal(same.invalidateStorage, false);
});

test('diffActivityTransitions detects finished render and invalidates videos, demos, and storage in QueryClient', async (t) => {
  const prev: ActivitySnapshot = {
    matches: [makeMatch({ status: 'composing' })],
    videos: [makeVideo({ status: 'composing' })],
    streams: [],
  };
  const next: ActivitySnapshot = {
    matches: [makeMatch({ status: 'done' })],
    videos: [makeVideo({ status: 'ready', downloadUrl: '/api/demos/job-1/renders/v/videos/out.mp4' })],
    streams: [],
  };

  const plan = diffActivityTransitions(prev, next);
  assert.equal(plan.invalidateVideos, true);
  assert.equal(plan.invalidateDemos, true);
  assert.equal(plan.invalidateStorage, true);
  assert.deepEqual(plan.changedVideoIds, ['video-1']);
  assert.deepEqual(plan.changedDemoIds, ['job-1']);
  assert.equal(plan.completedVideos.length, 1);

  const client = createStudioQueryClient();
  t.after(() => client.clear());
  client.setQueryData(studioQueryKeys.videos.list(), next.videos);
  client.setQueryData(studioQueryKeys.videos.list({ scope: 'shorts' }), next.videos);
  client.setQueryData(studioQueryKeys.videos.detail('video-1'), next.videos[0]);
  client.setQueryData(studioQueryKeys.videos.songs, []);
  client.setQueryData(studioQueryKeys.videos.presets, []);
  client.setQueryData(studioQueryKeys.demos.list, next.matches);
  client.setQueryData(studioQueryKeys.demos.detail('job-1'), next.matches[0]);
  client.setQueryData(studioQueryKeys.storage.usage, { jobs: [], totalBytes: 0, captureRetention: null });
  client.setQueryData(studioQueryKeys.faceit.followed, { enabled: true, players: [], refreshing: false });

  await applyActivityInvalidations({ queryClient: client, plan, skipRootLists: true });

  assert.equal(client.getQueryState(studioQueryKeys.videos.list())?.isInvalidated, false);
  assert.equal(client.getQueryState(studioQueryKeys.videos.list({ scope: 'shorts' }))?.isInvalidated, true);
  assert.equal(client.getQueryState(studioQueryKeys.videos.detail('video-1'))?.isInvalidated, true);
  assert.equal(client.getQueryState(studioQueryKeys.videos.songs)?.isInvalidated, false);
  assert.equal(client.getQueryState(studioQueryKeys.videos.presets)?.isInvalidated, false);
  assert.equal(client.getQueryState(studioQueryKeys.demos.list)?.isInvalidated, false);
  assert.equal(client.getQueryState(studioQueryKeys.demos.detail('job-1'))?.isInvalidated, true);
  assert.equal(client.getQueryState(studioQueryKeys.storage.usage)?.isInvalidated, true);
  assert.equal(client.getQueryState(studioQueryKeys.faceit.followed)?.isInvalidated, false);

  await applyActivityInvalidations({ queryClient: client, plan });
  assert.equal(client.getQueryState(studioQueryKeys.videos.list())?.isInvalidated, true);
  assert.equal(client.getQueryState(studioQueryKeys.demos.list)?.isInvalidated, true);
  assert.equal(client.getQueryState(studioQueryKeys.videos.songs)?.isInvalidated, false);
});

test('diffActivityTransitions detects external zv-mcp stream completion and new demo scan', () => {
  const prev: ActivitySnapshot = {
    matches: [],
    videos: [],
    streams: [makeStream({ id: 's-1', status: 'rendering' })],
  };
  const next: ActivitySnapshot = {
    matches: [makeMatch({ id: 'mcp-job', status: 'scanned' })],
    videos: [],
    streams: [makeStream({ id: 's-1', status: 'rendered' })],
  };

  const plan = diffActivityTransitions(prev, next);
  assert.equal(plan.invalidateDemos, true);
  assert.deepEqual(plan.changedDemoIds, ['mcp-job']);
  assert.equal(plan.invalidateStreams, true);
  assert.deepEqual(plan.changedStreamIds, ['s-1']);
  assert.equal(plan.invalidateVideos, true);
  assert.equal(plan.invalidateStorage, true);
});

test('computeActivityCounts and deriveStudioSystemReadiness summarize jobs and CS2/HLAE tools', () => {
  const jobs: ShellJob[] = [
    { id: '1', kind: 'reel', title: 'A', stage: 'recording', startedAt: 1, progress: null, href: '/mis-videos' },
    { id: '2', kind: 'reel', title: 'B', stage: 'composing', startedAt: 2, progress: null, href: '/mis-videos' },
    { id: '3', kind: 'parse', title: 'C', stage: 'parsing', startedAt: 3, progress: null, href: '/shorts' },
    { id: '4', kind: 'stream', title: 'D', stage: 'acquiring', startedAt: 4, progress: null, href: '/streams/4' },
    { id: '5', kind: 'reel', title: 'E', stage: 'queued', startedAt: 5, progress: null, href: '/mis-videos' },
  ];
  assert.deepEqual(computeActivityCounts(jobs), {
    total: 5,
    recording: 1,
    composing: 1,
    parsing: 1,
    acquiring: 1,
    queued: 1,
  });

  const loading = deriveStudioSystemReadiness(null);
  assert.equal(loading.status, 'loading');
  assert.equal(loading.cs2Ready, false);

  const readiness: CaptureReadiness = {
    recordEnabled: true,
    status: 'warning',
    tools: [
      { name: 'ZV_CS2_PATH', configured: true, accessible: true },
      { name: 'ZV_HLAE_PATH', configured: true, accessible: false },
      { name: 'ZV_RECORDER_PATH', configured: true, accessible: true },
    ],
  };
  const derived = deriveStudioSystemReadiness(readiness);
  assert.equal(derived.status, 'warning');
  assert.equal(derived.cs2Ready, true);
  assert.equal(derived.hlaeReady, false);
  assert.equal(derived.recorderReady, true);
});

test('StudioActivityProvider hydration gate keeps queries disabled until post-hydration on desktop', () => {
  assert.equal(isStudioActivityQueryEnabled({ isDesktop: true, hydrated: false }), false);
  assert.equal(isStudioActivityQueryEnabled({ isDesktop: false, hydrated: false }), false);
  assert.equal(isStudioActivityQueryEnabled({ isDesktop: false, hydrated: true }), false);
  assert.equal(isStudioActivityQueryEnabled({ isDesktop: true, hydrated: true }), true);
  assert.deepEqual(INITIAL_DOM_ACTIVITY_STATE, {
    isDocumentHidden: false,
    windowActive: true,
    captureActiveAttr: false,
  });
});
