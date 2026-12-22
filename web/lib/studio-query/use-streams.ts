import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cancelStream } from '../api/cancel-job.ts';
import {
  streamsApi,
  type StreamEditPlan,
  type StreamFileImportInput,
  type StreamJob,
  type StreamPlayScan,
  type StreamRenderState,
  type StreamSourceKind,
  type StreamSummary,
  type StreamVariant,
  type StreamVoiceSettings,
} from '../api/streams.ts';
import { currentEdition } from '../edition-routes.ts';
import { sortStreamJobs } from '../streams/list.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useStreamJobs(options?: { readonly enabled?: boolean }) {
  return useQuery<StreamJob[]>({
    queryKey: studioQueryKeys.streams.list,
    queryFn: () => streamsApi.listJobs(),
    select: sortStreamJobs,
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function useStreamJob(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<StreamJob | null>({
    queryKey: studioQueryKeys.streams.detail(jobId ?? ''),
    queryFn: () => streamsApi.getJob(jobId ?? ''),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useStreamEditPlan(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<StreamEditPlan>({
    queryKey: studioQueryKeys.streams.editPlan(jobId ?? ''),
    queryFn: () => streamsApi.getEditPlan(jobId ?? ''),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useStreamPlays(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<StreamPlayScan>({
    queryKey: studioQueryKeys.streams.plays(jobId ?? ''),
    queryFn: () => streamsApi.getPlays(jobId ?? ''),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useStreamSummary(jobId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<StreamSummary>({
    queryKey: studioQueryKeys.streams.summary(jobId ?? ''),
    queryFn: () => streamsApi.getSummary(jobId ?? ''),
    enabled: isDesktop() && Boolean(jobId) && (options?.enabled ?? true),
  });
}

export function useStreamRenderState(
  target: { readonly jobId: string; readonly variant: StreamVariant } | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  return useQuery<StreamRenderState>({
    queryKey: studioQueryKeys.streams.renderState(target?.jobId ?? '', target?.variant ?? ''),
    queryFn: () =>
      streamsApi.getRenderState(
        target?.jobId ?? '',
        target?.variant ?? 'streamer-vertical-stack-40-60',
      ),
    enabled: isDesktop() && Boolean(target?.jobId && target?.variant) && (options?.enabled ?? true),
  });
}

export function useCreateStreamFromUrlMutation() {
  const queryClient = useQueryClient();
  return useMutation<StreamJob, unknown, { sourceUrl: string; title?: string; sourceKind?: StreamSourceKind }>({
    mutationFn: (input) => streamsApi.createFromUrl(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useCreateStreamFromFileMutation() {
  const queryClient = useQueryClient();
  return useMutation<StreamJob, unknown, { file: File; input: StreamFileImportInput }>({
    mutationFn: ({ file, input }) => streamsApi.createFromFile(file, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useSaveStreamEditPlanMutation() {
  const queryClient = useQueryClient();
  return useMutation<StreamEditPlan, unknown, { jobId: string; plan: StreamEditPlan }>({
    mutationFn: ({ jobId, plan }) => streamsApi.putEditPlan(jobId, plan),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.editPlan(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(variables.jobId) }),
      ]);
    },
  });
}

export function useStartStreamRenderMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    StreamRenderState,
    unknown,
    { jobId: string; variant: StreamVariant; expectedEditPlanUpdatedAt: string }
  >({
    mutationFn: ({ jobId, variant, expectedEditPlanUpdatedAt }) =>
      streamsApi.startRender(jobId, variant, expectedEditPlanUpdatedAt),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.renderState(variables.jobId, variables.variant) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useStartStreamPlayScanMutation() {
  const queryClient = useQueryClient();
  return useMutation<StreamPlayScan, unknown, { jobId: string; voice: StreamVoiceSettings }>({
    mutationFn: ({ jobId, voice }) => streamsApi.startPlayScan(jobId, voice),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.plays(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(variables.jobId) }),
      ]);
    },
  });
}

export function useStartStreamSummaryMutation() {
  const queryClient = useQueryClient();
  return useMutation<StreamSummary, unknown, { jobId: string; playIds: readonly string[] }>({
    mutationFn: ({ jobId, playIds }) => streamsApi.startSummary(jobId, playIds),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.summary(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(variables.jobId) }),
      ]);
    },
  });
}

export function useDeleteStreamJobMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (jobId) => streamsApi.deleteJob(jobId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useDeleteStreamVideoMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, { jobId: string; variant: string; clipId: string }>({
    mutationFn: ({ jobId, variant, clipId }) => streamsApi.deleteVideo(jobId, variant, clipId),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(variables.jobId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.renderState(variables.jobId, variables.variant) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useCancelStreamMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (streamId) => cancelStream(streamId),
    onSuccess: async (_data, streamId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(streamId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}
