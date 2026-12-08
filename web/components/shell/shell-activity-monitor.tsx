'use client';

import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { subscribeToApiMutations } from '@/lib/api/edition-fetch';
import { streamsApi } from '@/lib/api/streams';
import { currentEdition } from '@/lib/edition-routes';
import {
  CAPTURE_ACTIVE_ATTRIBUTE,
  collectShellJobs,
  publishShellJobs,
  resetShellActivity,
  shellActivityIsStale,
  shellActivitySnapshot,
  subscribeToShellActivity,
} from '@/lib/shell-activity';
import {
  getSseConnectedSnapshot,
  useSseConnected,
} from '@/lib/studio-query/events';
import {
  SHELL_MONITOR_POLL_MS,
  resolveShellMonitorInterval,
} from '@/lib/studio-query/poll-cadence';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { browserWindowActivity } from '@/lib/window-activity';

type ShellMonitorTick = {
  readonly allRejected: boolean;
  readonly hasJobs: boolean;
};

function settled<T>(result: PromiseSettledResult<T[]>): T[] {
  return result.status === 'fulfilled' ? result.value : [];
}

export function ShellActivityMonitor(): null {
  const isDesktop = currentEdition() === 'desktop';
  const queryClient = useQueryClient();
  useSseConnected();
  const fastUntilRef = useRef(0);
  const changedRef = useRef(false);
  const refreshedAtRef = useRef(Number.NEGATIVE_INFINITY);
  const wasActiveRef = useRef(browserWindowActivity.isActive());

  useQuery<ShellMonitorTick>({
    queryKey: studioQueryKeys.shellActivity,
    enabled: isDesktop,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const now = Date.now();
      const changeDue =
        changedRef.current && now - refreshedAtRef.current >= SHELL_MONITOR_POLL_MS.changeRefreshGapMs;
      if (changeDue || shellActivityIsStale(now)) {
        changedRef.current = false;
        refreshedAtRef.current = now;
        const [videos, matches, streams] = await Promise.allSettled([
          api.listVideos(),
          api.listMatches(),
          streamsApi.listJobs(),
        ]);
        if (
          videos.status === 'rejected' &&
          matches.status === 'rejected' &&
          streams.status === 'rejected'
        ) {
          return { allRejected: true, hasJobs: true };
        }
        publishShellJobs(
          collectShellJobs({
            videos: settled(videos),
            matches: settled(matches),
            streams: settled(streams),
          }),
          Date.now(),
        );
      }
      return {
        allRejected: false,
        hasJobs: shellActivitySnapshot().jobs.length > 0,
      };
    },
    refetchInterval: (query) => {
      if (!isDesktop) return false;
      return resolveShellMonitorInterval({
        windowActive: browserWindowActivity.isActive(),
        allRejected: query.state.data?.allRejected ?? false,
        hasJobs: query.state.data?.hasJobs ?? shellActivitySnapshot().jobs.length > 0,
        now: Date.now(),
        fastUntil: fastUntilRef.current,
        sseConnected: getSseConnectedSnapshot(),
      });
    },
  });

  useEffect(() => {
    if (!isDesktop) return undefined;
    const root = document.documentElement;

    const mirror = (): void => {
      if (shellActivitySnapshot().capturing) {
        root.setAttribute(CAPTURE_ACTIVE_ATTRIBUTE, 'true');
      } else {
        root.removeAttribute(CAPTURE_ACTIVE_ATTRIBUTE);
      }
    };

    const unsubscribeMirror = subscribeToShellActivity(mirror);
    mirror();

    const unsubscribeActivity = browserWindowActivity.subscribe(() => {
      const active = browserWindowActivity.isActive();
      if (active && !wasActiveRef.current) {
        void queryClient.invalidateQueries({ queryKey: studioQueryKeys.shellActivity });
      }
      wasActiveRef.current = active;
    });

    const unsubscribeMutations = subscribeToApiMutations(() => {
      const now = Date.now();
      changedRef.current = true;
      fastUntilRef.current = now + SHELL_MONITOR_POLL_MS.afterChangeFastMs;
      if (now - refreshedAtRef.current >= SHELL_MONITOR_POLL_MS.changeRefreshGapMs) {
        void queryClient.invalidateQueries({ queryKey: studioQueryKeys.shellActivity });
      }
    });

    return () => {
      unsubscribeMirror();
      unsubscribeActivity();
      unsubscribeMutations();
      resetShellActivity();
      root.removeAttribute(CAPTURE_ACTIVE_ATTRIBUTE);
    };
  }, [isDesktop, queryClient]);

  return null;
}
