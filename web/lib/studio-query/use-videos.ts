import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/index.ts';
import type { PublishAssistant } from '../api/publish-assistant.ts';
import type { MusicChoice } from '../api/reel-music.ts';
import type { EditConfig, Preset, RenderMode, Song, Video } from '../api/types.ts';
import {
  fetchCoverCandidates,
  selectCoverFrame,
  type CoverCandidates,
  type CoverTarget,
  type SelectCoverInput,
} from '../api/thumbnails.ts';
import { deleteVideoVersion, listVideoVersions, type VideoVersion } from '../api/video-edit.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useVideos(options?: { readonly enabled?: boolean }) {
  return useQuery<Video[]>({
    queryKey: studioQueryKeys.videos.list(),
    queryFn: () => api.listVideos(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function useRecentVideos(limit = 8, options?: { readonly enabled?: boolean }) {
  return useQuery<Video[], unknown, Video[]>({
    queryKey: studioQueryKeys.videos.list(),
    queryFn: () => api.listVideos(),
    select: (videos) => videos.slice(0, limit),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 15_000,
  });
}

export function useVideo(videoId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<Video | null>({
    queryKey: studioQueryKeys.videos.detail(videoId ?? ''),
    queryFn: () => api.getVideo(videoId ?? ''),
    enabled: isDesktop() && Boolean(videoId) && (options?.enabled ?? true),
  });
}

export function useVideoVersions(
  target: { readonly jobId: string; readonly variant: string } | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  return useQuery<VideoVersion[]>({
    queryKey: studioQueryKeys.demos.versions(target?.jobId ?? '', target?.variant ?? ''),
    queryFn: ({ signal }) =>
      listVideoVersions({
        jobId: target?.jobId ?? '',
        variant: target?.variant ?? '',
        signal,
      }),
    enabled: isDesktop() && Boolean(target?.jobId && target?.variant) && (options?.enabled ?? true),
  });
}

export function usePublishAssistant(videoId: string | null | undefined, options?: { readonly enabled?: boolean }) {
  return useQuery<PublishAssistant>({
    queryKey: studioQueryKeys.videos.publishAssistant(videoId ?? ''),
    queryFn: () => api.getPublishAssistant(videoId ?? ''),
    enabled: isDesktop() && Boolean(videoId) && (options?.enabled ?? true),
  });
}

export function useSongs(options?: { readonly enabled?: boolean }) {
  return useQuery<Song[]>({
    queryKey: studioQueryKeys.videos.songs,
    queryFn: () => api.listSongs(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 5 * 60 * 1000,
  });
}

export function usePresets(options?: { readonly enabled?: boolean }) {
  return useQuery<Preset[]>({
    queryKey: studioQueryKeys.videos.presets,
    queryFn: () => api.listPresets(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 5 * 60 * 1000,
  });
}

export type CreateVideoInput = {
  matchId: string;
  playIds: string[];
  mode: RenderMode;
  songId?: string;
  musicVolume?: number;
  gameVolume?: number;
  variant?: string;
  editConfig?: EditConfig;
  signal?: AbortSignal;
};

export function useCreateVideoMutation() {
  const queryClient = useQueryClient();
  return useMutation<Video, unknown, CreateVideoInput>({
    mutationFn: (input) => api.createVideo(input),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(variables.matchId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useDeleteVideoMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (videoId) => api.deleteVideo(videoId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useDeleteLoteShortMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, { id: string; name: string }>({
    mutationFn: ({ id, name }) => api.deleteLoteShort(id, name),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useRetryVideoMutation() {
  const queryClient = useQueryClient();
  return useMutation<Video, unknown, string>({
    mutationFn: (videoId) => api.retryVideo(videoId),
    onSuccess: async (_data, videoId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.detail(videoId) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useRerenderVideoMusicMutation() {
  const queryClient = useQueryClient();
  return useMutation<Video, unknown, { id: string; choice: MusicChoice }>({
    mutationFn: ({ id, choice }) => api.rerenderVideoMusic(id, choice),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.detail(variables.id) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}

export function useDeleteVideoVersionMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, { jobId: string; variant: string; revision: string }>({
    mutationFn: (input) => deleteVideoVersion(input),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.versions(variables.jobId, variables.variant) }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }),
      ]);
    },
  });
}

export function useCoverCandidates(
  target: CoverTarget | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  return useQuery<CoverCandidates>({
    queryKey: studioQueryKeys.demos.coverCandidates(target?.jobId ?? '', target?.variant ?? '', target?.name ?? ''),
    queryFn: ({ signal }) =>
      fetchCoverCandidates({
        jobId: target?.jobId ?? '',
        variant: target?.variant ?? '',
        name: target?.name ?? '',
        revision: target?.revision,
        signal,
      }),
    enabled: isDesktop() && Boolean(target?.jobId && target?.variant && target?.name) && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}

export function useSelectVideoCoverMutation() {
  const queryClient = useQueryClient();
  return useMutation<CoverCandidates, Error, SelectCoverInput>({
    mutationFn: (input) => selectCoverFrame(input),
    onSuccess: async (data, variables) => {
      queryClient.setQueryData(
        studioQueryKeys.demos.coverCandidates(variables.jobId, variables.variant, variables.name),
        data,
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
        queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
      ]);
    },
  });
}
