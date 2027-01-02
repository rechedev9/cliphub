import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/index.ts';
import type { ScanDemoOptions } from '../api/client.ts';
import { cancelJob } from '../api/cancel-job.ts';
import { importDemoByUrl } from '../api/demo-url.ts';
import type { Match, Play } from '../api/types.ts';
import { currentEdition } from '../edition-routes.ts';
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

export function useMatch(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Match | null>({
    queryKey: studioQueryKeys.demos.detail(jobId ?? ''),
    queryFn: () => api.getMatch(jobId ?? ''),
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

export function useDeathClips(matchId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Play[]>({
    queryKey: studioQueryKeys.demos.deathClips(matchId ?? ''),
    queryFn: () => api.findDeathClips(matchId ?? ''),
    enabled: isDesktop() && Boolean(matchId) && (options?.enabled ?? true),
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
