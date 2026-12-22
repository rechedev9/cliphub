'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api/edition-fetch';
import type { CompileCandidate } from '@/components/videos/compile-videos-dialog';

export type SeriesJoin = {
  wanted: boolean;
  state: 'idle' | 'joining' | 'done' | 'failed';
  setWanted: (wanted: boolean) => void;
  retry: () => void;
  download: () => Promise<void>;
};

type Saved = { wanted: boolean; videoId?: string; source?: string };

function read(key: string): Saved {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && typeof value === 'object' && 'wanted' in value) {
      return {
        wanted: value.wanted === true,
        videoId: 'videoId' in value && typeof value.videoId === 'string' ? value.videoId : undefined,
        source: 'source' in value && typeof value.source === 'string' ? value.source : undefined,
      };
    }
  } catch {
    return { wanted: false };
  }
  return { wanted: false };
}

function write(key: string, value: Saved): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function useSeriesJoin({
  key,
  candidates,
  source,
  waiting,
}: {
  key: string;
  candidates: readonly CompileCandidate[];
  source: string;
  waiting: boolean;
}): SeriesJoin {
  const [saved, setSaved] = useState<Saved>({ wanted: false });
  const [loaded, setLoaded] = useState(false);
  const [joining, setJoining] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const running = useRef(false);

  useEffect(() => {
    setSaved(read(key));
    setLoaded(true);
  }, [key]);

  const store = useCallback(
    (next: Saved) => {
      setSaved(next);
      write(key, next);
    },
    [key],
  );

  const done = saved.videoId !== undefined && saved.source === source;

  useEffect(() => {
    if (!loaded || !saved.wanted || waiting || done || failed === source || candidates.length < 2 || running.current) return;
    running.current = true;
    setJoining(true);
    const segments = candidates.map((candidate) => ({
      job_id: candidate.jobId,
      variant: candidate.variant,
      name: candidate.name ?? '',
      title: candidate.defaultCardTitle.trim(),
    }));
    void apiFetch('/api/videos/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ segments }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('compile');
        const body: unknown = await response.json();
        if (!body || typeof body !== 'object' || !('video_id' in body) || typeof body.video_id !== 'string') {
          throw new Error('compile');
        }
        const next = { wanted: read(key).wanted, videoId: body.video_id, source };
        setSaved(next);
        write(key, next);
      })
      .catch(() => setFailed(source))
      .finally(() => {
        running.current = false;
        setJoining(false);
      });
  }, [loaded, saved.wanted, waiting, done, failed, source, candidates, key]);

  const download = useCallback(async () => {
    if (saved.videoId === undefined) return;
    const response = await apiFetch(`/api/videos/compiled/${encodeURIComponent(saved.videoId)}`);
    if (!response.ok) {
      store({ wanted: saved.wanted });
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = 'serie.mp4';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }, [saved, store]);

  let state: SeriesJoin['state'] = 'idle';
  if (joining) state = 'joining';
  else if (done) state = 'done';
  else if (failed === source) state = 'failed';

  return {
    wanted: saved.wanted,
    state,
    setWanted: (wanted) => {
      setFailed(null);
      store({ ...saved, wanted });
    },
    retry: () => setFailed(null),
    download,
  };
}
