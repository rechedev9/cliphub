import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { currentEdition } from '../edition-routes.ts';
import { listStudioDrafts, pruneOrphanDrafts, type StudioDraftEntry } from './drafts.ts';
import { studioQueryKeys } from './query-keys.ts';

function isDesktop(): boolean {
  return currentEdition() === 'desktop';
}

export function useRecentDrafts(limit: number | 'all' = 8, options?: { readonly enabled?: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery<StudioDraftEntry[], unknown, StudioDraftEntry[]>({
    queryKey: studioQueryKeys.drafts.recent,
    queryFn: () => listStudioDrafts(),
    select: (drafts) => limit === 'all' ? drafts : drafts.slice(0, limit),
    enabled: isDesktop() && (options?.enabled ?? true),
    staleTime: 0,
  });

  const pruneOrphans = useCallback(
    (validDemoIds: ReadonlySet<string>, validStreamIds: ReadonlySet<string>) => {
      const removed = pruneOrphanDrafts({ validDemoIds, validStreamIds });
      if (removed.length > 0) {
        void queryClient.invalidateQueries({ queryKey: studioQueryKeys.drafts.all });
      }
      return removed;
    },
    [queryClient],
  );

  return { ...query, pruneOrphans };
}
