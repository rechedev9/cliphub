'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { streamsApi, type StreamJob, type StreamPlayScan } from '@/lib/api/streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { scanVoiceSettings } from '@/lib/streams/detection';
import { awaitsFirstSearch, searchInProgress } from '@/lib/streams/finding';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useStartStreamPlayScanMutation } from '@/lib/studio-query/use-streams';

const POLL_MS = 1000;

export type FirstPlaySearch = { searching: boolean; scan: StreamPlayScan | undefined; skip: () => void };

export function useFirstPlaySearch(job: StreamJob | null, clipCount: number | undefined): FirstPlaySearch {
  const queryClient = useQueryClient();
  const { windowActive, captureActive } = useStudioActivity();
  const { mutate, isError: startFailed } = useStartStreamPlayScanMutation();
  const [openedId, setOpenedId] = useState<string | null>(null);
  const startedId = useRef<string | null>(null);

  const jobId = job?.id ?? '';
  const loaded = job !== null && clipCount !== undefined;
  const pending = loaded && openedId !== jobId && awaitsFirstSearch(job, clipCount);

  const query = useQuery<StreamPlayScan>({
    queryKey: studioQueryKeys.streams.plays(jobId),
    queryFn: () => streamsApi.getPlays(jobId),
    enabled: pending,
    refetchInterval: (current) => {
      if (!windowActive || current.state.data?.status !== 'running') return false;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : POLL_MS;
    },
  });
  const scan = query.data;
  const settled = query.isError || startFailed || (scan !== undefined && !searchInProgress(scan));

  useEffect(() => {
    if (!pending || scan?.status !== 'idle' || startedId.current === jobId) return;
    startedId.current = jobId;
    mutate(
      { jobId, voice: scanVoiceSettings(undefined) },
      { onSuccess: (started) => queryClient.setQueryData(studioQueryKeys.streams.plays(jobId), started) },
    );
  }, [pending, scan?.status, jobId, mutate, queryClient]);

  useEffect(() => {
    if (loaded && (!pending || settled)) setOpenedId(jobId);
  }, [loaded, pending, settled, jobId]);

  return { searching: pending && !settled, scan, skip: () => setOpenedId(jobId) };
}
