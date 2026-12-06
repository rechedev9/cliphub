'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Music, Pause, Play } from 'lucide-react';
import { humanErrorText } from '@/lib/human-error';
import type { Song, Video } from '@/lib/api/types';
import { DEFAULT_EDIT_CONFIG } from '@/lib/api/reel-store';
import {
  GAME_VOLUME_DEFAULT_PERCENT,
  GAME_VOLUME_MAX_PERCENT,
  GAME_VOLUME_MIN_PERCENT,
  GAME_VOLUME_STEP_PERCENT,
  MUSIC_VOLUME_DEFAULT_PERCENT,
  MUSIC_VOLUME_MAX_PERCENT,
  MUSIC_VOLUME_MIN_PERCENT,
  MUSIC_VOLUME_STEP_PERCENT,
  gameVolumePercentToRequest,
  gameVolumeRequestToPercent,
  musicChoicesEqual,
  musicVolumePercentToRequest,
  musicVolumeRequestToPercent,
  type MusicChoice,
} from '@/lib/api/reel-music';
import { PRODUCT_NAME } from '@/lib/product-name';
import { canRerenderWithMusic, reelCreativeBrief } from '@/lib/reel-brief';
import { usePresets, useRerenderVideoMusicMutation, useSongs } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ds/dialog';
import { Slider } from '@/components/ds/slider';
import { Surface } from '@/components/ds/surface';

function mmss(totalSec: number): string {
  if (!totalSec || totalSec < 0) return '';
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function LibraryMusicDialog({
  open,
  video,
  onOpenChange,
  onApplied,
  onCloseAutoFocus,
}: {
  open: boolean;
  video: Video;
  onOpenChange: (open: boolean) => void;
  onApplied: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}): ReactNode {
  const original = currentMusicChoice(video);
  const [song, setSong] = useState<Song | null>(null);
  const [volumePercent, setVolumePercent] = useState(MUSIC_VOLUME_DEFAULT_PERCENT);
  const [gameVolumePercent, setGameVolumePercent] = useState(GAME_VOLUME_DEFAULT_PERCENT);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasOpen = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playRequestRef = useRef(0);

  const songsQuery = useSongs({ enabled: open });
  const presetsQuery = usePresets({ enabled: open });
  const rerenderMutation = useRerenderVideoMusicMutation();

  const songs = songsQuery.data ?? null;
  const presets = presetsQuery.data ?? [];
  const preset =
    presets.find((item) => item.name === video.variant) ??
    presets.find((item) => item.default) ??
    presets[0] ??
    null;

  useEffect(() => {
    if (open && !wasOpen.current) {
      setSong(
        video.songId
          ? { id: video.songId, title: video.songId, artist: '', genre: '', previewUrl: '', durationSec: 0 }
          : null,
      );
      setVolumePercent(musicVolumeRequestToPercent(video.musicVolume));
      setGameVolumePercent(gameVolumeRequestToPercent(video.gameVolume));
      setError(null);
    }
    if (!open) {
      audioRef.current?.pause();
      setPlayingId(null);
    }
    wasOpen.current = open;
  }, [open, video.songId, video.musicVolume, video.gameVolume]);

  useEffect(() => {
    if (!open || !video.songId || songs === null) return;
    const matched = songs.find((item) => item.id === video.songId);
    if (matched) {
      setSong((current) => (current?.id === matched.id && current.previewUrl === matched.previewUrl ? current : matched));
    }
  }, [open, video.songId, songs]);

  async function togglePlay(candidate: Song): Promise<void> {
    const audio = audioRef.current;
    if (!audio) return;
    const request = ++playRequestRef.current;
    if (playingId === candidate.id) {
      audio.pause();
      setPlayingId(null);
      return;
    }
    if (!audio.paused) {
      await new Promise<void>((resolve) => {
        audio.addEventListener('pause', () => resolve(), { once: true });
        audio.pause();
      });
      if (request !== playRequestRef.current) return;
    }
    audio.src = candidate.previewUrl;
    audio.currentTime = 0;
    try {
      await audio.play();
      if (request === playRequestRef.current) setPlayingId(candidate.id);
    } catch {
      if (request === playRequestRef.current) setPlayingId(null);
    }
  }

  const draft: MusicChoice = song
    ? {
        songId: song.id,
        musicVolume: musicVolumePercentToRequest(volumePercent),
        gameVolume: gameVolumePercentToRequest(gameVolumePercent),
      }
    : {};
  const musicChanged = !musicChoicesEqual(original, draft);
  const briefItems = reelCreativeBrief(
    video.editConfig ?? DEFAULT_EDIT_CONFIG,
    preset,
    song
      ? { status: 'track', title: song.title, volumePercent, gameVolumePercent }
      : { status: 'none' },
  );
  const busy = rerenderMutation.isPending;
  const ready = canRerenderWithMusic({ busy, musicChanged });

  async function apply(): Promise<void> {
    if (!ready) return;
    setError(null);
    try {
      await rerenderMutation.mutateAsync({ id: video.id, choice: draft });
      onOpenChange(false);
      onApplied();
    } catch (err) {
      setError(humanErrorText({ error: err, lead: 'No se pudo volver a montar el vídeo con la música.' }));
    }
  }

  let songListContent: ReactNode;
  if (songs === null) {
    songListContent = (
      <div className="flex flex-col gap-2" role="status" aria-label="Cargando música">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-12 animate-pulse rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card)"
          />
        ))}
      </div>
    );
  } else if (songs.length === 0) {
    songListContent = (
      <p className="px-2 py-8 text-center text-[13px] text-(--sp-ink-2)">
        No se encontró el catálogo de música. Reinicia {PRODUCT_NAME} o continúa sin música.
      </p>
    );
  } else {
    songListContent = (
      <ul className="flex flex-col gap-1.5">
        {songs.map((candidate) => {
          const selected = song?.id === candidate.id;
          const playing = playingId === candidate.id;
          const duration = mmss(candidate.durationSec);
          return (
            <li key={candidate.id}>
              <Surface
                level={selected ? 'z3' : 'z2'}
                radius="control"
                className={cn(
                  'flex items-center gap-2.5 px-2.5 py-2',
                  selected && 'border-white/35',
                )}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={playing ? `Pausar ${candidate.title}` : `Escuchar ${candidate.title}`}
                  onClick={() => void togglePlay(candidate)}
                >
                  {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                </Button>
                <button
                  type="button"
                  onClick={() => setSong(candidate)}
                  className="flex min-w-0 flex-1 flex-col text-left"
                >
                  <span className="truncate text-[13px] font-medium text-(--sp-ink-1)">
                    {candidate.title}
                  </span>
                  <span className="truncate text-xs text-(--sp-ink-3)">
                    {[candidate.artist, candidate.genre, duration].filter(Boolean).join(' · ')}
                  </span>
                </button>
                {selected ? (
                  <Badge tone="brand">
                    <Check aria-hidden className="size-3" />
                    Elegida
                  </Badge>
                ) : (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setSong(candidate)}>
                    Elegir
                  </Button>
                )}
              </Surface>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{video.songId ? 'Cambiar música' : 'Añadir música'}</DialogTitle>
          <DialogDescription>
            La captura no se repite. El vídeo se vuelve a montar y sustituye al MP4 actual.
          </DialogDescription>
        </DialogHeader>

        <audio
          ref={audioRef}
          preload="none"
          onPause={() => setPlayingId(null)}
          onEnded={() => setPlayingId(null)}
          className="hidden"
        />

        <div className="max-h-[18rem] overflow-y-auto pr-1">{songListContent}</div>

        {song ? (
          <Surface level="z1" radius="control" className="flex flex-col gap-3 px-4 py-3">
            <div className="flex items-center gap-4">
              <label
                htmlFor={`library-music-volume-${video.id}`}
                className="w-36 shrink-0 text-xs text-(--sp-ink-2)"
              >
                Música <span className="font-mono text-(--sp-ink-1) tabular-nums">· {volumePercent} %</span>
              </label>
              <Slider
                id={`library-music-volume-${video.id}`}
                min={MUSIC_VOLUME_MIN_PERCENT}
                max={MUSIC_VOLUME_MAX_PERCENT}
                step={MUSIC_VOLUME_STEP_PERCENT}
                value={volumePercent}
                disabled={busy}
                onChange={(event) => setVolumePercent(Number(event.target.value))}
              />
            </div>
            <div className="flex items-center gap-4">
              <label
                htmlFor={`library-game-volume-${video.id}`}
                className="w-36 shrink-0 text-xs text-(--sp-ink-2)"
              >
                Juego <span className="font-mono text-(--sp-ink-1) tabular-nums">· {gameVolumePercent} %</span>
              </label>
              <Slider
                id={`library-game-volume-${video.id}`}
                min={GAME_VOLUME_MIN_PERCENT}
                max={GAME_VOLUME_MAX_PERCENT}
                step={GAME_VOLUME_STEP_PERCENT}
                value={gameVolumePercent}
                disabled={busy}
                onChange={(event) => setGameVolumePercent(Number(event.target.value))}
              />
            </div>
          </Surface>
        ) : null}

        {video.songId || song ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={busy || !song}
            onClick={() => {
              setSong(null);
              setVolumePercent(MUSIC_VOLUME_DEFAULT_PERCENT);
              setGameVolumePercent(GAME_VOLUME_DEFAULT_PERCENT);
            }}
          >
            Quitar música
          </Button>
        ) : null}

        <Surface level="z1" radius="control" className="px-4 py-3" aria-labelledby={`library-music-brief-${video.id}`}>
          <p id={`library-music-brief-${video.id}`} className="text-xs font-semibold text-(--sp-ink-1)">
            Configuración del render
          </p>
          <dl className="mt-2.5 grid gap-x-6 gap-y-1.5 text-[13px]">
            {briefItems.map((item) => (
              <div key={item.label} className="flex min-w-0 flex-wrap gap-x-1.5">
                <dt className="shrink-0 text-(--sp-ink-3)">{item.label}:</dt>
                <dd className="min-w-0 break-words text-(--sp-ink-1)">{item.value}</dd>
              </div>
            ))}
          </dl>
        </Surface>

        {error ? (
          <p role="alert" className="text-[13px] text-(--sp-danger)">
            {error}
          </p>
        ) : null}

        <Button
          type="button"
          variant="primary"
          className="w-full"
          disabled={!ready}
          loading={busy}
          loadingText="Aplicando música…"
          onClick={() => void apply()}
        >
          <Music aria-hidden /> Aplicar música
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function currentMusicChoice(video: Video): MusicChoice {
  return video.songId
    ? { songId: video.songId, musicVolume: video.musicVolume, gameVolume: video.gameVolume }
    : {};
}
