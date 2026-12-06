import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/index.ts';
import type { StorageFiles, StorageUsage } from '../api/storage.ts';
import { fetchStorageSpace, setCaptureRetention } from '../api/video-edit.ts';
import { currentEdition } from '../edition-routes.ts';
import type { SpaceCheck } from '../produce/edit-capture.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useStorageUsage(options?: { readonly enabled?: boolean }) {
  return useQuery<StorageUsage>({
    queryKey: studioQueryKeys.storage.usage,
    queryFn: () => api.getStorage(),
    enabled: isDesktop() && (options?.enabled ?? true),
  });
}

export function useStorageFiles(options?: {
  readonly enabled?: boolean;
  readonly refetchInterval?: number | false | ((query: { state: { data?: StorageFiles } }) => number | false);
}) {
  return useQuery<StorageFiles>({
    queryKey: studioQueryKeys.storage.files,
    queryFn: () => api.listStorageFiles(),
    enabled: isDesktop() && (options?.enabled ?? true),
    refetchInterval: options?.refetchInterval ?? ((query) => (query.state.data?.scanning ? 2000 : false)),
  });
}

export function useStorageSpace(
  input: { readonly captureSeconds: number; readonly renderSeconds: number } | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const captureSeconds = input?.captureSeconds ?? 0;
  const renderSeconds = input?.renderSeconds ?? 0;
  return useQuery<SpaceCheck | null>({
    queryKey: studioQueryKeys.storage.space(captureSeconds, renderSeconds),
    queryFn: ({ signal }) => fetchStorageSpace({ captureSeconds, renderSeconds, signal }),
    enabled: isDesktop() && Boolean(input) && (options?.enabled ?? true),
  });
}

export function useRescanStorageFilesMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, void>({
    mutationFn: () => api.rescanStorageFiles(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.files });
    },
  });
}

export function useDeleteStorageFileMutation() {
  const queryClient = useQueryClient();
  return useMutation<number, unknown, string>({
    mutationFn: (path) => api.deleteStorageFile(path),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.all }),
      ]);
    },
  });
}

export function useRevealStorageFileMutation() {
  return useMutation<void, unknown, string>({
    mutationFn: (path) => api.revealStorageFile(path),
  });
}

export function useDeleteJobCapturesMutation() {
  const queryClient = useQueryClient();
  return useMutation<number, unknown, string>({
    mutationFn: (jobId) => api.deleteJobCaptures(jobId),
    onSuccess: async (_bytes, jobId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.fullDemoPlan(jobId) }),
      ]);
    },
  });
}

export function useSetCaptureRetentionMutation() {
  const queryClient = useQueryClient();
  return useMutation<number, unknown, number>({
    mutationFn: (keep) => setCaptureRetention(keep),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all });
    },
  });
}
