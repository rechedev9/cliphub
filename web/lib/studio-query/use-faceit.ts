import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  followFaceitPlayer,
  getFaceitMatch,
  getFaceitRanking,
  importFaceitMatchDemo,
  listFaceitCountries,
  listFaceitMatches,
  listFollowedFaceitPlayers,
  lookupFaceitPlayer,
  unfollowFaceitPlayer,
  type FaceitFollowedList,
  type FaceitFollowedPlayer,
  type FaceitMatch,
  type FaceitMatchRoom,
  type FaceitPlayer,
  type FaceitRanking,
} from '../api/faceit.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys, type FaceitRankingScope } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useFollowedFaceitPlayers(options?: { readonly enabled?: boolean }) {
  return useQuery<FaceitFollowedList>({
    queryKey: studioQueryKeys.faceit.followed,
    queryFn: () => listFollowedFaceitPlayers(),
    enabled: isDesktop() && (options?.enabled ?? true),
  });
}

export function useFaceitCountries(options?: { readonly enabled?: boolean }) {
  return useQuery<string[]>({
    queryKey: studioQueryKeys.faceit.countries,
    queryFn: () => listFaceitCountries(),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 10 * 60 * 1000,
  });
}

export function useFaceitRanking(
  scope: FaceitRankingScope | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const fallbackScope: FaceitRankingScope = scope ?? {
    kind: 'region',
    code: 'EU',
    offset: 0,
    limit: 20,
  };
  return useQuery<FaceitRanking>({
    queryKey: studioQueryKeys.faceit.ranking(fallbackScope),
    queryFn: () => getFaceitRanking(fallbackScope),
    enabled: isDesktop() && Boolean(scope && scope.code !== '') && (options?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useLookupFaceitPlayer(
  nickname: string | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const trimmed = (nickname ?? '').trim();
  return useQuery<FaceitPlayer>({
    queryKey: studioQueryKeys.faceit.player(trimmed),
    queryFn: () => lookupFaceitPlayer(trimmed),
    enabled: isDesktop() && trimmed !== '' && (options?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useFaceitMatches(
  playerId: string | null | undefined,
  options?: { readonly limit?: number; readonly enabled?: boolean },
) {
  const limit = options?.limit ?? 20;
  return useQuery<FaceitMatch[]>({
    queryKey: studioQueryKeys.faceit.matches(playerId ?? '', limit),
    queryFn: () => listFaceitMatches(playerId ?? '', limit),
    enabled: isDesktop() && Boolean(playerId) && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}

export function useFaceitMatch(
  roomId: string | null | undefined,
  options?: { readonly enabled?: boolean },
) {
  const trimmed = (roomId ?? '').trim();
  return useQuery<FaceitMatchRoom>({
    queryKey: studioQueryKeys.faceit.match(trimmed),
    queryFn: () => getFaceitMatch(trimmed),
    enabled: isDesktop() && trimmed !== '' && (options?.enabled ?? true),
    staleTime: 30_000,
  });
}

export function useFollowFaceitPlayerMutation() {
  const queryClient = useQueryClient();
  return useMutation<FaceitFollowedPlayer, unknown, string>({
    mutationFn: (nickname) => followFaceitPlayer(nickname),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.faceit.followed });
    },
  });
}

export function useUnfollowFaceitPlayerMutation() {
  const queryClient = useQueryClient();
  return useMutation<void, unknown, string>({
    mutationFn: (playerId) => unfollowFaceitPlayer(playerId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.faceit.followed });
    },
  });
}

export function useImportFaceitMatchDemoMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roomId: string) => importFaceitMatchDemo(roomId),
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
