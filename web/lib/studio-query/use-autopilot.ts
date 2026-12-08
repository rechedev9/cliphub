import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  dismissAutopilotMatch,
  getAutopilotSettings,
  importAutopilotMatch,
  listAutopilotMatches,
  saveAutopilotSettings,
  scanAutopilotMatches,
  type AutopilotImportInput,
  type AutopilotImportResult,
  type AutopilotMatch,
  type AutopilotMatchesList,
  type AutopilotScanResult,
  type AutopilotSettings,
} from '../api/autopilot.ts';
import {
  AUTO_SHORTS_DEFAULT_LIMIT,
  AUTO_SHORTS_DEFAULT_MIN_SCORE,
  parseShortsBatch,
  shortsBatchUrl,
} from '../api/auto-shorts.ts';
import { apiFetch } from '../api/edition-fetch.ts';
import { parseAutopilotProposedMoment, type AutopilotProposedMoment } from '../api/autopilot.ts';
import { currentEdition } from '../edition-routes.ts';
import { getSseConnectedSnapshot, useSseConnected } from './events.ts';
import { resolveAutopilotPollInterval } from './poll-cadence.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

const ACTIVE_JOB_STATUSES: ReadonlySet<string> = new Set(['queued', 'scanning', 'parsing']);

export function useAutopilotMatches(options?: { readonly enabled?: boolean }) {
  useSseConnected();
  return useQuery<AutopilotMatchesList>({
    queryKey: studioQueryKeys.autopilot.matches,
    queryFn: ({ signal }) => listAutopilotMatches({ signal }),
    enabled: isDesktop() && (options?.enabled ?? true),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const hasInFlight = data.matches.some(
        (m) => m.status === 'imported' && m.jobStatus !== undefined && ACTIVE_JOB_STATUSES.has(m.jobStatus),
      );
      return resolveAutopilotPollInterval({
        windowActive: true,
        hasInFlight,
        sseConnected: getSseConnectedSnapshot(),
      });
    },
  });
}

export function useScanAutopilotMutation() {
  const queryClient = useQueryClient();
  return useMutation<AutopilotScanResult, unknown, void>({
    mutationFn: () => scanAutopilotMatches(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.matches });
    },
  });
}

export function useDismissAutopilotMatchMutation() {
  const queryClient = useQueryClient();
  return useMutation<AutopilotMatch | null, unknown, string>({
    mutationFn: (id) => dismissAutopilotMatch(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.matches });
    },
  });
}

export function useImportAutopilotMatchMutation() {
  const queryClient = useQueryClient();
  return useMutation<AutopilotImportResult, unknown, { readonly id: string; readonly input?: AutopilotImportInput }>({
    mutationFn: ({ id, input }) => importAutopilotMatch(id, input),
    onSuccess: async (result) => {
      if (result.kind === 'imported') {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.matches }),
          queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
          queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
        ]);
      }
    },
  });
}

export function useAutopilotSettings(options?: { readonly enabled?: boolean }) {
  return useQuery<AutopilotSettings>({
    queryKey: studioQueryKeys.settings.autopilot,
    queryFn: () => getAutopilotSettings(),
    enabled: isDesktop() && (options?.enabled ?? true),
  });
}

export function useUpdateAutopilotSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation<AutopilotSettings, unknown, AutopilotSettings>({
    mutationFn: (settings) => saveAutopilotSettings(settings),
    onSuccess: (saved) => {
      queryClient.setQueryData(studioQueryKeys.settings.autopilot, saved);
    },
  });
}

export type ProposedShortsBatch = {
  readonly segmentIds: readonly string[];
  readonly moments: readonly AutopilotProposedMoment[];
};

export function useAutopilotProposedShorts(jobId: string | undefined, enabled: boolean) {
  return useQuery<ProposedShortsBatch>({
    queryKey: studioQueryKeys.autopilot.proposedShorts(jobId ?? ''),
    queryFn: async ({ signal }) => {
      if (!jobId) return { segmentIds: [], moments: [] };
      const url = shortsBatchUrl(jobId, {
        minScore: AUTO_SHORTS_DEFAULT_MIN_SCORE,
        limit: AUTO_SHORTS_DEFAULT_LIMIT,
      });
      const res = await apiFetch(url, { cache: 'no-store', signal });
      if (!res.ok) throw new Error(`shorts-batch ${res.status}`);
      const raw: unknown = await res.json();
      const batch = parseShortsBatch(raw);
      const rawMoments = typeof raw === 'object' && raw !== null ? Reflect.get(raw, 'moments') : undefined;
      const moments = Array.isArray(rawMoments)
        ? rawMoments.flatMap((item) => {
            const parsed = parseAutopilotProposedMoment(item);
            return parsed === null ? [] : [parsed];
          })
        : [];
      return { segmentIds: batch?.segmentIds ?? [], moments };
    },
    enabled: isDesktop() && enabled && jobId !== undefined && jobId !== '',
    staleTime: 60_000,
  });
}
