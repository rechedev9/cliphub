import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getChannelStyle, saveChannelStyle, type ChannelStyle } from '../channel-style.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useChannelStyle(options?: { readonly enabled?: boolean }) {
  return useQuery<ChannelStyle>({
    queryKey: studioQueryKeys.settings.channelStyle,
    queryFn: ({ signal }) => getChannelStyle(signal),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useSaveChannelStyleMutation() {
  const queryClient = useQueryClient();
  return useMutation<ChannelStyle, unknown, ChannelStyle>({
    mutationFn: (style) => saveChannelStyle(style),
    onSuccess: (style) => {
      queryClient.setQueryData(studioQueryKeys.settings.channelStyle, style);
    },
  });
}
