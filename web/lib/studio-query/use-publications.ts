import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  connectYouTube,
  deleteVideoPublication,
  disconnectYouTube,
  fetchVideoPublications,
  fetchYouTubeStatus,
  refreshPublicationStats,
  upsertVideoPublication,
  type ConnectYouTubeInput,
  type PublicationFilter,
  type UpsertPublicationInput,
  type VideoPublication,
  type YouTubeConnectResult,
  type YouTubeStatus,
} from '../api/publications.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useVideoPublications(
  filter?: PublicationFilter,
  options?: { readonly enabled?: boolean },
) {
  const keyFilter =
    filter?.jobId !== undefined || filter?.variant !== undefined
      ? { jobId: filter?.jobId, variant: filter?.variant }
      : undefined;
  return useQuery<VideoPublication[]>({
    queryKey: studioQueryKeys.videos.publicationsList(keyFilter),
    queryFn: ({ signal }) => fetchVideoPublications({ ...filter, signal }),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function useUpsertVideoPublicationMutation() {
  const queryClient = useQueryClient();
  return useMutation<VideoPublication, Error, UpsertPublicationInput>({
    mutationFn: (input) => upsertVideoPublication(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.publications });
    },
  });
}

export function useDeleteVideoPublicationMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: (id) => deleteVideoPublication(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.publications });
    },
  });
}

export function useRefreshPublicationStatsMutation() {
  const queryClient = useQueryClient();
  return useMutation<VideoPublication, Error, string>({
    mutationFn: (id) => refreshPublicationStats(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.publications });
    },
  });
}

export function useYouTubeStatus(options?: { readonly enabled?: boolean }) {
  return useQuery<YouTubeStatus>({
    queryKey: studioQueryKeys.settings.youtubeAccount,
    queryFn: ({ signal }) => fetchYouTubeStatus({ signal }),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
    refetchInterval: (query) => (query.state.data?.connecting === true ? 1500 : false),
  });
}

export function useConnectYouTubeMutation() {
  const queryClient = useQueryClient();
  return useMutation<YouTubeConnectResult, Error, ConnectYouTubeInput | undefined>({
    mutationFn: (input) => connectYouTube(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.youtubeAccount });
    },
  });
}

export function useDisconnectYouTubeMutation() {
  const queryClient = useQueryClient();
  return useMutation<YouTubeStatus, Error, void>({
    mutationFn: () => disconnectYouTube(),
    onSuccess: async (status) => {
      queryClient.setQueryData(studioQueryKeys.settings.youtubeAccount, status);
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.youtubeAccount });
    },
  });
}
