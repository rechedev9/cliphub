'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import type { Song } from '@/lib/api/types';
import { MUSIC_VOLUMES, NO_MUSIC_VALUE } from '@/lib/streams/plan';
import { claimMediaPlayback } from '@/lib/media-playback-owner';
import { Button } from '@/components/ds/button';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Select } from '@/components/ds/select';
import { Switch } from '@/components/ds/switch';
import { StreamStepCard } from '@/components/streams/step-card';

export function StreamMusicCard({
  songs,
  musicKey,
  volume,
  grade,
  busy,
  onMusicKey,
  onMusicVolume,
  onGrade,
}: {
  songs: Song[] | null;
  musicKey: string;
  volume: number;
  grade: boolean;
  busy: boolean;
  onMusicKey: (key: string) => void;
  onMusicVolume: (volume: number) => void;
  onGrade: (grade: boolean) => void;
}): ReactNode {
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const previewRequest = useRef(0);
  const releaseOwner = useRef<() => void>(() => {});

  const selectedSong = songs?.find((song) => song.id === musicKey);

  const stopAndResetPreview = useCallback(() => {
    previewRequest.current += 1;
    releaseOwner.current();
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setPreviewPlaying(false);
  }, []);

  useEffect(() => {
    stopAndResetPreview();
    setPreviewError(null);
  }, [musicKey, busy, stopAndResetPreview]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      previewRequest.current += 1;
      releaseOwner.current();
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    };
  }, []);

  const togglePreview = async (): Promise<void> => {
    const audio = audioRef.current;
    if (!audio || !selectedSong?.previewUrl || busy || songs === null) return;

    if (previewPlaying) {
      stopAndResetPreview();
      return;
    }

    const request = ++previewRequest.current;
    setPreviewError(null);
    releaseOwner.current = claimMediaPlayback(audio, stopAndResetPreview);
    try {
      await audio.play();
      if (previewRequest.current === request) setPreviewPlaying(true);
      else audio.pause();
    } catch {
      if (previewRequest.current !== request) return;
      releaseOwner.current();
      audio.pause();
      audio.currentTime = 0;
      setPreviewPlaying(false);
      setPreviewError('No se pudo reproducir la vista previa de esta canción.');
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <StreamStepCard title="Pista del catálogo">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Select
              id="stream-music"
              aria-label="Música de fondo"
              value={musicKey || NO_MUSIC_VALUE}
              disabled={busy || songs === null}
              onChange={(e) => onMusicKey(e.target.value === NO_MUSIC_VALUE ? '' : e.target.value)}
            >
              <option value={NO_MUSIC_VALUE}>Ninguna</option>
              {(songs ?? []).map((song) => (
                <option key={song.id} value={song.id}>
                  {song.title}
                  {song.genre ? ` · ${song.genre}` : ''}
                </option>
              ))}
            </Select>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            disabled={busy || songs === null || !selectedSong?.previewUrl}
            onClick={() => void togglePreview()}
            aria-label={`${previewPlaying ? 'Pausar' : 'Escuchar'} ${selectedSong?.title ?? 'música seleccionada'}`}
          >
            {previewPlaying ? <Pause aria-hidden /> : <Play aria-hidden />}
          </Button>
        </div>
        <audio
          ref={audioRef}
          src={selectedSong?.previewUrl}
          preload="none"
          data-music-preview
          className="hidden"
          onPlay={() => setPreviewPlaying(true)}
          onPause={() => setPreviewPlaying(false)}
          onEnded={stopAndResetPreview}
          onError={() => {
            stopAndResetPreview();
            setPreviewError('No se pudo reproducir la vista previa de esta canción.');
          }}
        />
        {songs === null ? (
          <p role="status" className="flex items-center gap-2 text-xs text-(--sp-ink-3)">
            <Loader2 aria-hidden className="size-3.5 animate-spin" />
            Cargando catálogo local
          </p>
        ) : null}
        {songs !== null && songs.length === 0 ? (
          <p className="text-xs text-(--sp-ink-3)">
            No hay pistas en el catálogo local. El render seguirá adelante sin música.
          </p>
        ) : null}
        {previewError ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            {previewError}
          </p>
        ) : null}
        <p className="text-xs text-(--sp-ink-3)">La música se mezcla bajo el audio del streamer.</p>
      </StreamStepCard>

      {musicKey ? (
        <StreamStepCard title="Volumen de la música">
          <SegmentedControl
            aria-label="Volumen de música"
            size="sm"
            value={String(volume)}
            onValueChange={(v) => v && onMusicVolume(Number(v))}
            options={MUSIC_VOLUMES.map((v) => ({
              value: String(v.value),
              label: v.label,
              disabled: busy,
            }))}
            className="w-full"
          />
        </StreamStepCard>
      ) : null}

      <StreamStepCard
        title="Realce de color"
        control={<Switch aria-label="Realce de color" checked={grade} disabled={busy} onCheckedChange={onGrade} />}
      >
        <p className="font-display text-xs font-semibold text-(--sp-ink-1)">
          {grade ? 'Activado' : 'Desactivado'}
        </p>
        <p className="text-xs text-(--sp-ink-3)">Ligero realce de contraste y saturación en cada Short.</p>
      </StreamStepCard>
    </div>
  );
}
