import type { QueryClient } from '@tanstack/react-query';
import type { StreamJob } from '../api/streams.ts';
import type { CaptureReadiness, CaptureStatus, Match, Video } from '../api/types.ts';
import type { ShellJob } from '../shell-activity.ts';
import { studioQueryKeys } from './query-keys.ts';

export const STUDIO_POLL_INTERVALS = {
  activeMs: 1500,
  captureActiveMs: 4000,
  idleMs: 15000,
  sseFallbackMs: 60_000,
} as const;

export const INITIAL_DOM_ACTIVITY_STATE = {
  isDocumentHidden: false,
  windowActive: true,
  captureActiveAttr: false,
} as const;

export function isStudioActivityQueryEnabled(input: {
  readonly isDesktop: boolean;
  readonly hydrated: boolean;
}): boolean {
  return input.isDesktop && input.hydrated;
}

export type ActivityPollInput = {
  readonly isDocumentHidden: boolean;
  readonly windowActivity: string | null | undefined;
  readonly captureActiveAttr: boolean;
  readonly hasActiveJobs: boolean;
  readonly sseConnected?: boolean;
};

export function resolveActivityPollInterval(input: ActivityPollInput): number | false {
  if (input.isDocumentHidden || input.windowActivity === 'inactive') return false;
  if (input.sseConnected === true) return STUDIO_POLL_INTERVALS.sseFallbackMs;
  if (input.captureActiveAttr) return STUDIO_POLL_INTERVALS.captureActiveMs;
  if (input.hasActiveJobs) return STUDIO_POLL_INTERVALS.activeMs;
  return STUDIO_POLL_INTERVALS.idleMs;
}

export type StudioActivityCounts = {
  readonly total: number;
  readonly recording: number;
  readonly composing: number;
  readonly parsing: number;
  readonly acquiring: number;
  readonly queued: number;
};

export function computeActivityCounts(jobs: readonly ShellJob[]): StudioActivityCounts {
  let recording = 0;
  let composing = 0;
  let parsing = 0;
  let acquiring = 0;
  let queued = 0;

  for (const job of jobs) {
    if (job.stage === 'recording') recording += 1;
    else if (job.stage === 'composing') composing += 1;
    else if (job.stage === 'parsing') parsing += 1;
    else if (job.stage === 'acquiring') acquiring += 1;
    else if (job.stage === 'queued') queued += 1;
  }

  return {
    total: jobs.length,
    recording,
    composing,
    parsing,
    acquiring,
    queued,
  };
}

export type StudioSystemReadiness = {
  readonly readiness: CaptureReadiness | null;
  readonly status: CaptureStatus | 'loading';
  readonly cs2Ready: boolean;
  readonly hlaeReady: boolean;
  readonly recorderReady: boolean;
};

export function deriveStudioSystemReadiness(readiness: CaptureReadiness | null): StudioSystemReadiness {
  if (readiness === null) {
    return {
      readiness: null,
      status: 'loading',
      cs2Ready: false,
      hlaeReady: false,
      recorderReady: false,
    };
  }
  const byName = new Map(readiness.tools.map((tool) => [tool.name, tool]));
  return {
    readiness,
    status: readiness.status,
    cs2Ready: Boolean(byName.get('ZV_CS2_PATH')?.accessible),
    hlaeReady: Boolean(byName.get('ZV_HLAE_PATH')?.accessible),
    recorderReady: Boolean(byName.get('ZV_RECORDER_PATH')?.accessible),
  };
}

export type ActivitySnapshot = {
  readonly matches: readonly Match[];
  readonly videos: readonly Video[];
  readonly streams: readonly StreamJob[];
};

export type ActivityInvalidationPlan = {
  readonly invalidateVideos: boolean;
  readonly invalidateDemos: boolean;
  readonly invalidateStreams: boolean;
  readonly invalidateStorage: boolean;
  readonly changedDemoIds: readonly string[];
  readonly changedVideoIds: readonly string[];
  readonly changedStreamIds: readonly string[];
  readonly completedVideos: readonly Video[];
  readonly failedVideos: readonly Video[];
};

const EMPTY_PLAN: ActivityInvalidationPlan = {
  invalidateVideos: false,
  invalidateDemos: false,
  invalidateStreams: false,
  invalidateStorage: false,
  changedDemoIds: [],
  changedVideoIds: [],
  changedStreamIds: [],
  completedVideos: [],
  failedVideos: [],
};

const TERMINAL_DEMO_STATUSES: ReadonlySet<string> = new Set([
  'parsed',
  'recorded',
  'composed',
  'done',
  'failed',
  'review_required',
]);

function matchSignature(match: Match): string {
  return `${match.status ?? ''}|${match.decentPlays}|${match.player ?? ''}|${match.failureReason ?? ''}`;
}

function videoSignature(video: Video): string {
  return `${video.status}|${video.artifactRevision ?? ''}|${video.downloadUrl ?? ''}|${video.thumbnailUrl ?? ''}|${video.failureReason ?? ''}`;
}

function streamSignature(stream: StreamJob): string {
  return `${stream.status}|${stream.updated_at ?? ''}|${stream.rendered_outputs?.length ?? 0}|${stream.failure_reason ?? ''}`;
}

export function diffActivityTransitions(
  previous: ActivitySnapshot | null,
  next: ActivitySnapshot,
): ActivityInvalidationPlan {
  if (previous === null) return EMPTY_PLAN;

  const changedDemoIds = new Set<string>();
  const changedVideoIds = new Set<string>();
  const changedStreamIds = new Set<string>();
  const completedVideos: Video[] = [];
  const failedVideos: Video[] = [];

  let invalidateVideos = false;
  let invalidateDemos = false;
  let invalidateStreams = false;
  let invalidateStorage = false;

  const prevMatches = new Map(previous.matches.map((match) => [match.id, match]));
  const nextMatches = new Map(next.matches.map((match) => [match.id, match]));

  for (const [id, match] of nextMatches) {
    const prev = prevMatches.get(id);
    if (prev === undefined) {
      invalidateDemos = true;
      changedDemoIds.add(id);
      continue;
    }
    if (matchSignature(prev) !== matchSignature(match)) {
      invalidateDemos = true;
      changedDemoIds.add(id);
      if (match.status !== undefined && TERMINAL_DEMO_STATUSES.has(match.status)) {
        invalidateStorage = true;
      }
    }
  }
  for (const id of prevMatches.keys()) {
    if (!nextMatches.has(id)) {
      invalidateDemos = true;
      invalidateStorage = true;
      changedDemoIds.add(id);
    }
  }

  const prevVideos = new Map(previous.videos.map((video) => [video.id, video]));
  const nextVideos = new Map(next.videos.map((video) => [video.id, video]));

  for (const [id, video] of nextVideos) {
    const prev = prevVideos.get(id);
    if (prev === undefined) {
      invalidateVideos = true;
      changedVideoIds.add(id);
      if (video.jobId) changedDemoIds.add(video.jobId);
      if (video.status === 'ready') {
        completedVideos.push(video);
        invalidateDemos = true;
        invalidateStorage = true;
      } else if (video.status === 'failed') {
        failedVideos.push(video);
      }
      continue;
    }
    if (videoSignature(prev) !== videoSignature(video)) {
      invalidateVideos = true;
      changedVideoIds.add(id);
      if (video.jobId) changedDemoIds.add(video.jobId);
      if (prev.status !== 'ready' && video.status === 'ready') {
        completedVideos.push(video);
        invalidateDemos = true;
        invalidateStorage = true;
      } else if (prev.status !== 'failed' && video.status === 'failed') {
        failedVideos.push(video);
      }
    }
  }
  for (const [id, prev] of prevVideos) {
    if (!nextVideos.has(id)) {
      invalidateVideos = true;
      invalidateStorage = true;
      changedVideoIds.add(id);
      if (prev.jobId) changedDemoIds.add(prev.jobId);
    }
  }

  const prevStreams = new Map(previous.streams.map((stream) => [stream.id, stream]));
  const nextStreams = new Map(next.streams.map((stream) => [stream.id, stream]));

  for (const [id, stream] of nextStreams) {
    const prev = prevStreams.get(id);
    if (prev === undefined) {
      invalidateStreams = true;
      changedStreamIds.add(id);
      if (stream.status === 'rendered') {
        invalidateVideos = true;
        invalidateStorage = true;
      }
      continue;
    }
    if (streamSignature(prev) !== streamSignature(stream)) {
      invalidateStreams = true;
      changedStreamIds.add(id);
      if (
        (prev.status !== 'rendered' && stream.status === 'rendered') ||
        (prev.rendered_outputs?.length ?? 0) !== (stream.rendered_outputs?.length ?? 0)
      ) {
        invalidateVideos = true;
        invalidateStorage = true;
      }
    }
  }
  for (const id of prevStreams.keys()) {
    if (!nextStreams.has(id)) {
      invalidateStreams = true;
      invalidateVideos = true;
      invalidateStorage = true;
      changedStreamIds.add(id);
    }
  }

  return {
    invalidateVideos,
    invalidateDemos,
    invalidateStreams,
    invalidateStorage,
    changedDemoIds: Array.from(changedDemoIds),
    changedVideoIds: Array.from(changedVideoIds),
    changedStreamIds: Array.from(changedStreamIds),
    completedVideos,
    failedVideos,
  };
}

export function hasInvalidationWork(plan: ActivityInvalidationPlan): boolean {
  return (
    plan.invalidateVideos ||
    plan.invalidateDemos ||
    plan.invalidateStreams ||
    plan.invalidateStorage ||
    plan.changedDemoIds.length > 0 ||
    plan.changedVideoIds.length > 0 ||
    plan.changedStreamIds.length > 0
  );
}

export type ApplyActivityInvalidationsInput = {
  readonly queryClient: QueryClient;
  readonly plan: ActivityInvalidationPlan;
  readonly skipRootLists?: boolean;
};

function isFilteredVideoListQuery(queryKey: readonly unknown[]): boolean {
  return queryKey[0] === 'videos' && queryKey[1] === 'list' && queryKey.length > 2;
}

export async function applyActivityInvalidations({
  queryClient,
  plan,
  skipRootLists = false,
}: ApplyActivityInvalidationsInput): Promise<void> {
  if (!hasInvalidationWork(plan)) return;

  const tasks: Array<Promise<void>> = [];

  if (plan.invalidateVideos) {
    if (!skipRootLists) {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.list(), exact: true }));
    }
    tasks.push(
      queryClient.invalidateQueries({
        predicate: (query) => isFilteredVideoListQuery(query.queryKey),
      }),
    );
  }
  for (const videoId of plan.changedVideoIds) {
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.detail(videoId) }));
  }

  if (plan.invalidateDemos) {
    if (!skipRootLists) {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list, exact: true }));
    }
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.planReady }));
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.list }));
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.seriesList }));
  }
  for (const jobId of plan.changedDemoIds) {
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(jobId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.status.job(jobId) }));
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.scan(jobId) }));
  }

  if (plan.invalidateStreams) {
    if (!skipRootLists) {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list, exact: true }));
    }
  }
  for (const streamId of plan.changedStreamIds) {
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(streamId) }));
  }

  if (plan.invalidateStorage) {
    tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }));
  }

  await Promise.all(tasks);
}
