import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/index.ts';
import type { ScanDemoOptions } from '../api/client.ts';
import { cancelJob } from '../api/cancel-job.ts';
import { importDemoByUrl } from '../api/demo-url.ts';
import { getFaceitScoreboard, type FaceitScoreboard } from '../api/faceit-scoreboard.ts';
import type { SeriesSummary } from '../api/jobs-index.ts';
import type { Match, Play, ScannedDemo, SeriesDemo } from '../api/types.ts';
import { checkFullDemoCapture } from '../api/video-edit.ts';
import { currentEdition } from '../edition-routes.ts';
import {
  loadFullDemoCameraCandidates,
  loadFullDemoPlan,
  saveFullDemoPlan,
  type FullDemoCameraCandidates,
  type FullDemoDocument,
  type FullDemoOptions,
  type FullDemoPlanEnvelope,
} from '../full-demo-plan.ts';
import type { CaptureCheck } from '../produce/edit-capture.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useMatches(options?: { readonly enabled?: boolean }) {
  return useQuery<Match[]>({
    queryKey: studioQueryKeys.demos.list,
    queryFn: () => api.listMatches(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function usePlanReadyMatches(options?: { readonly enabled?: boolean }) {
  return useQuery<Match[]>({
    queryKey: studioQueryKeys.demos.planReady,
    queryFn: () => api.listPlanReadyMatches(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function useSeriesSummaries(options?: { readonly enabled?: boolean }) {
  return useQuery<SeriesSummary[]>({
    queryKey: studioQueryKeys.jobs.seriesList,
    queryFn: () => api.listSeriesSummaries(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function useSeries(seriesId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<SeriesDemo[]>({
    queryKey: studioQueryKeys.jobs.series(seriesId ?? ''),
    queryFn: () => api.getSeries(seriesId ?? ''),
    enabled: isDesktop() && Boolean(seriesId) && (options?.enabled ?? true),
  });
}

export function useMatch(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Match | null>({
    queryKey: studioQueryKeys.demos.detail(jobId ?? ''),
    queryFn: () => api.getMatch(jobId ?? ''),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useScannedDemo(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<ScannedDemo | null>({
    queryKey: studioQueryKeys.jobs.scan(jobId ?? ''),
    queryFn: () => api.getScan(jobId ?? ''),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useClips(matchId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Play[]>({
    queryKey: studioQueryKeys.demos.clips(matchId ?? ''),
    queryFn: () => api.findClips(matchId ?? ''),
    enabled: isDesktop() && Boolean(matchId) && (options?.enabled ?? true),
  });
}

export function useRecapClips(matchId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Play[]>({
    queryKey: studioQueryKeys.demos.recapClips(matchId ?? ''),
    queryFn: () => api.findRecapClips(matchId ?? ''),
    enabled: isDesktop() && Boolean(matchId) && (options?.enabled ?? true),
  });
}

export function useDeathClips(matchId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Play[]>({
    queryKey: studioQueryKeys.demos.deathClips(matchId ?? ''),
    queryFn: () => api.findDeathClips(matchId ?? ''),
    enabled: isDesktop() && Boolean(matchId) && (options?.enabled ?? true),
  });
}

export function useFaceitScoreboard(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<FaceitScoreboard | null>({
    queryKey: studioQueryKeys.demos.faceitScoreboard(jobId ?? ''),
    queryFn: ({ signal }) => getFaceitScoreboard(jobId ?? '', signal),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useFullDemoPlan(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<FullDemoPlanEnvelope>({
    queryKey: studioQueryKeys.demos.fullDemoPlan(jobId ?? ''),
    queryFn: ({ signal }) => loadFullDemoPlan(jobId ?? '', signal),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useFullDemoCameraCandidates(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<FullDemoCameraCandidates | null>({
    queryKey: studioQueryKeys.demos.fullDemoCameraCandidates(jobId ?? ''),
    queryFn: ({ signal }) => loadFullDemoCameraCandidates(jobId ?? '', signal),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useScanDemoMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, opts }: { file: File; opts?: ScanDemoOptions }) => api.scanDemo(file, opts),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.seriesList }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useParseDemoMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { jobId: string; steamId: string; teammates?: readonly string[] }) => api.parseDemo(input),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.planReady }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.scan(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useDeleteMatchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => api.deleteMatch(jobId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useDeleteSeriesMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seriesId: string) => api.deleteSeries(seriesId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useCancelJobMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => cancelJob(jobId),
    onSuccess: async (_data, jobId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.status.job(jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useSaveFullDemoPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation<FullDemoDocument, unknown, { jobId: string; options: FullDemoOptions }>({
    mutationFn: ({ jobId, options }) => saveFullDemoPlan(jobId, options),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.fullDemoPlan(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(variables.jobId) }),
      ]);
    },
  });
}

export function useCheckFullDemoCaptureMutation() {
  return useMutation<CaptureCheck | null, unknown, { jobId: string; options: FullDemoOptions; signal?: AbortSignal }>({
    mutationFn: (input) => checkFullDemoCapture(input),
  });
}

export function useImportDemoUrlMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { readonly url: string; readonly targetSteamId?: string; readonly seriesId?: string }) =>
      importDemoByUrl(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.seriesList }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.library.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}
