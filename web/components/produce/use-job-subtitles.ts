'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LibraryApiError } from '@/lib/api/library';
import { extractDemoVoice, installTranscriber } from '@/lib/api/voice';
import { fetchJobSubtitles, subtitleAvailability, type JobSubtitles } from '@/lib/produce/subtitles';
import { voiceErrorText } from '@/lib/replay/voice-errors';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';

const POLL_MS = 3000;
const CAPTURE_POLL_MS = 4000;

export type JobSubtitlesOptions = {
  jobId: string;
  voices: boolean;
  voicesLabel: string;
  enabled: boolean;
  planAvailability?: string | null;
  onAvailability?: (availability: string | null) => void;
};

export function useJobSubtitles({
  jobId,
  voices,
  voicesLabel,
  enabled,
  planAvailability = null,
  onAvailability,
}: JobSubtitlesOptions) {
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const extractedFor = useRef<string | null>(null);
  const queryKey = useMemo(() => ['produce', 'subtitles', jobId] as const, [jobId]);

  const subsQuery = useQuery<JobSubtitles>({
    queryKey,
    queryFn: () => fetchJobSubtitles(jobId),
    refetchInterval: (q) => {
      if (!activity.windowActive) return false;
      const data = q.state.data;
      const waiting =
        data !== undefined &&
        (['queued', 'running'].includes(data.state) ||
          data.transcriber.state === 'installing' ||
          data.availability === 'extracting');
      if (!waiting) return false;
      return activity.captureActive ? CAPTURE_POLL_MS : POLL_MS;
    },
  });

  const subs = subsQuery.data ?? null;
  const loadError = subsQuery.isError ? 'No se pudieron leer las voces de esta demo.' : null;
  const load = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  const checked =
    planAvailability !== null && planAvailability !== 'not_requested'
      ? planAvailability
      : (subs?.availability ?? planAvailability);
  const availability = subtitleAvailability({ voices, voicesLabel, availability: checked });
  const reportAvailability = useRef(onAvailability);
  reportAvailability.current = onAvailability;
  useEffect(() => {
    reportAvailability.current?.(checked);
  }, [checked]);

  const matchId = subs?.match_id ?? null;
  const unread = subs?.availability === 'not_requested';
  useEffect(() => {
    if (matchId === null || !unread || extractedFor.current === matchId) return;
    extractedFor.current = matchId;
    void extractDemoVoice(matchId).then(load, () => undefined);
  }, [load, matchId, unread]);

  const install = useCallback(async (): Promise<void> => {
    setInstalling(true);
    setInstallError(null);
    try {
      await installTranscriber();
      await load();
    } catch (error) {
      setInstallError(voiceErrorText(error instanceof LibraryApiError ? error.code : undefined, 'No se pudo descargar el transcriptor.'));
    } finally {
      setInstalling(false);
    }
  }, [load]);

  const missing = enabled && availability.enabled && subs?.transcriber.state === 'not_installed';
  useEffect(() => {
    if (!missing || installing || installError !== null) return;
    void install();
  }, [install, installError, installing, missing]);

  return { subs, loadError, load, matchId, availability, install, installing, installError };
}

export type JobSubtitlesSource = ReturnType<typeof useJobSubtitles>;
