'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { QueryClientProvider, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { subscribeToApiMutations } from '@/lib/api/edition-fetch';
import { streamsApi, type StreamJob } from '@/lib/api/streams';
import type { CaptureReadiness, CaptureStatus, Match, Video } from '@/lib/api/types';
import { currentEdition } from '@/lib/edition-routes';
import { progressSince as computeProgressSince } from '@/lib/job-stall';
import { sortStreamJobs } from '@/lib/streams/list';
import {
  CAPTURE_ACTIVE_ATTRIBUTE,
  collectShellJobs,
  publishShellJobs,
  resetShellActivity,
  type ShellJob,
} from '@/lib/shell-activity';
import { browserWindowActivity } from '@/lib/window-activity';
import {
  INITIAL_DOM_ACTIVITY_STATE,
  applyActivityInvalidations,
  computeActivityCounts,
  deriveStudioSystemReadiness,
  diffActivityTransitions,
  isStudioActivityQueryEnabled,
  resolveActivityPollInterval,
  type ActivitySnapshot,
  type StudioActivityCounts,
} from '@/lib/studio-query/activity';
import { toStudioApiError, type StudioApiError } from '@/lib/studio-query/api-error';
import { connectStudioEvents, getSseConnectedSnapshot, useSseConnected } from '@/lib/studio-query/events';
import { getSharedStudioQueryClient } from '@/lib/studio-query/query-client';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';

const AFTER_MUTATION_FAST_MS = 15_000;
const WINDOW_ACTIVITY_ATTRIBUTE = 'data-window-activity';

const EMPTY_COUNTS: StudioActivityCounts = {
  total: 0,
  recording: 0,
  composing: 0,
  parsing: 0,
  acquiring: 0,
  queued: 0,
};

const EMPTY_PROGRESS_SINCE: ReadonlyMap<string, number> = new Map();

export type StudioActivityValue = {
  readonly jobs: readonly ShellJob[];
  readonly counts: StudioActivityCounts;
  readonly capturing: boolean;
  readonly captureActive: boolean;
  readonly windowActive: boolean;
  readonly recordingJob: ShellJob | null;
  readonly readiness: CaptureReadiness | null;
  readonly readinessStatus: CaptureStatus | 'loading';
  readonly cs2Ready: boolean;
  readonly hlaeReady: boolean;
  readonly recorderReady: boolean;
  readonly pollIntervalMs: number | false;
  readonly sseConnected: boolean;
  readonly lastUpdatedAt: number;
  readonly progressSince: ReadonlyMap<string, number>;
  readonly error: StudioApiError | null;
  readonly isOffline: boolean;
  readonly isFetching: boolean;
  readonly refresh: () => Promise<void>;
};

const DEFAULT_ACTIVITY_VALUE: StudioActivityValue = {
  jobs: [],
  counts: EMPTY_COUNTS,
  capturing: false,
  captureActive: false,
  windowActive: true,
  recordingJob: null,
  readiness: null,
  readinessStatus: 'loading',
  cs2Ready: false,
  hlaeReady: false,
  recorderReady: false,
  pollIntervalMs: false,
  sseConnected: false,
  lastUpdatedAt: 0,
  progressSince: EMPTY_PROGRESS_SINCE,
  error: null,
  isOffline: false,
  isFetching: false,
  refresh: async () => undefined,
};

const StudioActivityContext = createContext<StudioActivityValue>(DEFAULT_ACTIVITY_VALUE);

type ActivityQueryState = {
  readonly jobs: readonly ShellJob[];
  readonly capturing: boolean;
  readonly snapshot: ActivitySnapshot;
  readonly updatedAt: number;
  readonly progressSince: ReadonlyMap<string, number>;
};

type DomActivityState = {
  readonly isDocumentHidden: boolean;
  readonly windowActive: boolean;
  readonly captureActiveAttr: boolean;
};

function readDomActivityState(): DomActivityState {
  if (typeof document === 'undefined') {
    return {
      isDocumentHidden: false,
      windowActive: true,
      captureActiveAttr: false,
    };
  }
  const root = document.documentElement;
  const windowAttr = root.getAttribute(WINDOW_ACTIVITY_ATTRIBUTE);
  const captureAttr = root.getAttribute(CAPTURE_ACTIVE_ATTRIBUTE) === 'true';
  const isDocumentHidden = document.visibilityState === 'hidden';
  const windowActive = windowAttr !== 'inactive' && browserWindowActivity.isActive();
  return {
    isDocumentHidden,
    windowActive,
    captureActiveAttr: captureAttr,
  };
}

function sortShellJobs(jobs: readonly ShellJob[]): ShellJob[] {
  const rank: Record<ShellJob['stage'], number> = {
    recording: 0,
    composing: 1,
    acquiring: 2,
    parsing: 3,
    queued: 4,
  };
  return [...jobs].sort((a, b) => {
    const diff = rank[a.stage] - rank[b.stage];
    return diff !== 0 ? diff : a.startedAt - b.startedAt;
  });
}

function firstRejectionReason(
  results: readonly PromiseSettledResult<unknown>[],
): unknown {
  for (const result of results) {
    if (result.status === 'rejected') return result.reason;
  }
  return new Error('No se pudo contactar con el servicio local.');
}

export function StudioQueryProvider({
  children,
  client,
}: {
  readonly children: ReactNode;
  readonly client?: QueryClient;
}) {
  const [queryClient] = useState<QueryClient>(() => client ?? getSharedStudioQueryClient());
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

export function StudioActivityProvider({ children }: { readonly children: ReactNode }) {
  const isDesktop = currentEdition() === 'desktop';
  const queryClient = useQueryClient();
  const previousSnapshotRef = useRef<ActivitySnapshot | null>(null);
  const fastUntilRef = useRef(0);
  const [hydrated, setHydrated] = useState(false);
  const [mutationFastActive, setMutationFastActive] = useState(false);
  const [domState, setDomState] = useState<DomActivityState>(INITIAL_DOM_ACTIVITY_STATE);
  const wasActiveRef = useRef(INITIAL_DOM_ACTIVITY_STATE.windowActive && !INITIAL_DOM_ACTIVITY_STATE.isDocumentHidden);
  const lastProgressSinceRef = useRef<ReadonlyMap<string, number>>(EMPTY_PROGRESS_SINCE);
  const sseConnected = useSseConnected();
  const queriesEnabled = isStudioActivityQueryEnabled({ isDesktop, hydrated });

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!queriesEnabled) return undefined;
    return connectStudioEvents({ queryClient });
  }, [queriesEnabled, queryClient]);

  const activityQuery = useQuery<ActivityQueryState, StudioApiError>({
    queryKey: studioQueryKeys.activity,
    enabled: queriesEnabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<ActivityQueryState> => {
      const results = await Promise.allSettled([
        api.listMatches(),
        api.listVideos(),
        streamsApi.listJobs(),
      ]);
      const [matchesResult, videosResult, streamsResult] = results;

      if (
        matchesResult.status === 'rejected' &&
        videosResult.status === 'rejected' &&
        streamsResult.status === 'rejected'
      ) {
        throw toStudioApiError(firstRejectionReason(results), {
          lead: 'No se pudo actualizar la actividad de Studio.',
        });
      }

      const prev = previousSnapshotRef.current;
      const matches: readonly Match[] =
        matchesResult.status === 'fulfilled' ? matchesResult.value : (prev?.matches ?? []);
      const videos: readonly Video[] =
        videosResult.status === 'fulfilled' ? videosResult.value : (prev?.videos ?? []);
      const streams: readonly StreamJob[] =
        streamsResult.status === 'fulfilled' ? streamsResult.value : (prev?.streams ?? []);

      const nextSnapshot: ActivitySnapshot = { matches, videos, streams };

      if (matchesResult.status === 'fulfilled') {
        queryClient.setQueryData(studioQueryKeys.demos.list, matches);
      }
      if (videosResult.status === 'fulfilled') {
        queryClient.setQueryData(studioQueryKeys.videos.list(), videos);
      }
      if (streamsResult.status === 'fulfilled') {
        queryClient.setQueryData(studioQueryKeys.streams.list, sortStreamJobs(streams));
      }

      const transitionPlan = diffActivityTransitions(prev, nextSnapshot);
      previousSnapshotRef.current = nextSnapshot;
      void applyActivityInvalidations({
        queryClient,
        plan: transitionPlan,
        skipRootLists: true,
      });

      const now = Date.now();
      const sortedJobs = sortShellJobs(collectShellJobs({ videos, matches, streams }));
      const capturing = sortedJobs.some((job) => job.stage === 'recording' || job.stage === 'composing');
      const prevJobs = prev ? sortShellJobs(collectShellJobs(prev)) : [];
      const nextProgressSince = computeProgressSince(prevJobs, lastProgressSinceRef.current, sortedJobs, now);
      lastProgressSinceRef.current = nextProgressSince;

      if (
        matchesResult.status === 'fulfilled' &&
        videosResult.status === 'fulfilled' &&
        streamsResult.status === 'fulfilled'
      ) {
        publishShellJobs(sortedJobs, now);
      }

      return {
        jobs: sortedJobs,
        capturing,
        snapshot: nextSnapshot,
        updatedAt: now,
        progressSince: nextProgressSince,
      };
    },
    refetchInterval: (query) => {
      if (!queriesEnabled) return false;
      const state = readDomActivityState();
      const data = query.state.data;
      const hasActiveJobs = (data?.jobs.length ?? 0) > 0 || Date.now() < fastUntilRef.current;
      return resolveActivityPollInterval({
        isDocumentHidden: state.isDocumentHidden,
        windowActivity: state.windowActive ? 'active' : 'inactive',
        captureActiveAttr: state.captureActiveAttr || Boolean(data?.capturing),
        hasActiveJobs,
        sseConnected: getSseConnectedSnapshot(),
      });
    },
  });

  const readinessQuery = useQuery<CaptureReadiness, StudioApiError>({
    queryKey: studioQueryKeys.status.captureReadiness,
    enabled: queriesEnabled,
    staleTime: 30_000,
    queryFn: () => api.getCaptureReadiness(),
  });

  const refresh = useCallback(async (): Promise<void> => {
    if (!queriesEnabled) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      queryClient.invalidateQueries({ queryKey: studioQueryKeys.status.captureReadiness }),
    ]);
  }, [queriesEnabled, queryClient]);

  useEffect(() => {
    if (!isDesktop || typeof document === 'undefined') return undefined;

    const syncDom = (): void => {
      const next = readDomActivityState();
      setDomState((current) => {
        if (
          current.isDocumentHidden === next.isDocumentHidden &&
          current.windowActive === next.windowActive &&
          current.captureActiveAttr === next.captureActiveAttr
        ) {
          return current;
        }
        return next;
      });
      const nowActive = next.windowActive && !next.isDocumentHidden;
      if (nowActive && !wasActiveRef.current) {
        void queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity });
      }
      wasActiveRef.current = nowActive;
    };

    const unsubscribeActivity = browserWindowActivity.subscribe(syncDom);
    document.addEventListener('visibilitychange', syncDom);
    const observer = new MutationObserver(syncDom);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [WINDOW_ACTIVITY_ATTRIBUTE, CAPTURE_ACTIVE_ATTRIBUTE],
    });

    let fastTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribeMutations = subscribeToApiMutations(() => {
      fastUntilRef.current = Date.now() + AFTER_MUTATION_FAST_MS;
      setMutationFastActive(true);
      if (fastTimer !== undefined) clearTimeout(fastTimer);
      fastTimer = setTimeout(() => {
        setMutationFastActive(Date.now() < fastUntilRef.current);
      }, AFTER_MUTATION_FAST_MS);
      void queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity });
    });

    syncDom();

    return () => {
      if (fastTimer !== undefined) clearTimeout(fastTimer);
      unsubscribeActivity();
      document.removeEventListener('visibilitychange', syncDom);
      observer.disconnect();
      unsubscribeMutations();
      resetShellActivity();
      document.documentElement.removeAttribute(CAPTURE_ACTIVE_ATTRIBUTE);
    };
  }, [isDesktop, queryClient]);

  const capturing = activityQuery.data?.capturing ?? false;

  useEffect(() => {
    if (!isDesktop || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (capturing) {
      root.setAttribute(CAPTURE_ACTIVE_ATTRIBUTE, 'true');
    } else {
      root.removeAttribute(CAPTURE_ACTIVE_ATTRIBUTE);
    }
  }, [capturing, isDesktop]);

  const value = useMemo<StudioActivityValue>(() => {
    if (!isDesktop) {
      return DEFAULT_ACTIVITY_VALUE;
    }

    const jobs = activityQuery.data?.jobs ?? [];
    const counts = computeActivityCounts(jobs);
    const recordingJob = jobs.find((job) => job.stage === 'recording') ?? null;
    const readinessInfo = deriveStudioSystemReadiness(readinessQuery.data ?? null);
    const normalizedError = activityQuery.error
      ? toStudioApiError(activityQuery.error)
      : null;
    const captureActive = domState.captureActiveAttr || capturing;
    const pollIntervalMs = resolveActivityPollInterval({
      isDocumentHidden: domState.isDocumentHidden,
      windowActivity: domState.windowActive ? 'active' : 'inactive',
      captureActiveAttr: captureActive,
      hasActiveJobs: jobs.length > 0 || mutationFastActive,
      sseConnected,
    });

    return {
      jobs,
      counts,
      capturing,
      captureActive,
      windowActive: domState.windowActive && !domState.isDocumentHidden,
      recordingJob,
      readiness: readinessInfo.readiness,
      readinessStatus: readinessInfo.status,
      cs2Ready: readinessInfo.cs2Ready,
      hlaeReady: readinessInfo.hlaeReady,
      recorderReady: readinessInfo.recorderReady,
      pollIntervalMs,
      sseConnected,
      lastUpdatedAt: activityQuery.data?.updatedAt ?? 0,
      progressSince: activityQuery.data?.progressSince ?? EMPTY_PROGRESS_SINCE,
      error: normalizedError,
      isOffline: normalizedError?.offline ?? readinessInfo.status === 'offline',
      isFetching: activityQuery.isFetching,
      refresh,
    };
  }, [
    activityQuery.data,
    activityQuery.error,
    activityQuery.isFetching,
    capturing,
    domState,
    isDesktop,
    mutationFastActive,
    readinessQuery.data,
    refresh,
    sseConnected,
  ]);

  return (
    <StudioActivityContext.Provider value={value}>
      {children}
    </StudioActivityContext.Provider>
  );
}

export function StudioProviders({
  children,
  client,
}: {
  readonly children: ReactNode;
  readonly client?: QueryClient;
}) {
  return (
    <StudioQueryProvider client={client}>
      <StudioActivityProvider>{children}</StudioActivityProvider>
    </StudioQueryProvider>
  );
}

export function useStudioActivity(): StudioActivityValue {
  return useContext(StudioActivityContext);
}
