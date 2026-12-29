'use client';

import { type ReactNode } from 'react';
import { Check, ChevronDown, Music, Pause, Play } from 'lucide-react';
import type { Song } from '@/lib/api/types';
import {
  GAME_VOLUME_MAX_PERCENT,
  GAME_VOLUME_MIN_PERCENT,
  GAME_VOLUME_STEP_PERCENT,
  MUSIC_VOLUME_MAX_PERCENT,
  MUSIC_VOLUME_MIN_PERCENT,
  MUSIC_VOLUME_STEP_PERCENT,
} from '@/lib/api/reel-music';
import { PRODUCT_NAME } from '@/lib/product-name';
import type { CreativeBriefItem } from '@/lib/reel-brief';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { DialogFooter } from '@/components/ds/dialog';
import { Slider } from '@/components/ds/slider';
import { Surface } from '@/components/ds/surface';

function mmss(totalSec: number): string {
  if (!totalSec || totalSec < 0) return '';
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function LibraryMusicDialogPanel({
  videoId,
  currentSongId,
  song,
  songs,
  playingId,
  volumePercent,
  gameVolumePercent,
  busy,
  ready,
  error,
  briefItems,
  onTogglePlay,
  onSelectSong,
  onChangeVolume,
  onChangeGameVolume,
  onClearMusic,
  onApply,
}: {
  videoId: string;
  currentSongId: string | undefined;
  song: Song | null;
  songs: Song[] | null;
  playingId: string | null;
  volumePercent: number;
  gameVolumePercent: number;
  busy: boolean;
  ready: boolean;
  error: string | null;
  briefItems: CreativeBriefItem[];
  onTogglePlay: (candidate: Song) => void;
  onSelectSong: (candidate: Song) => void;
  onChangeVolume: (percent: number) => void;
  onChangeGameVolume: (percent: number) => void;
  onClearMusic: () => void;
  onApply: () => void;
}): ReactNode {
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
                className={cn('flex items-center gap-2.5 px-2.5 py-2', selected && 'border-white/35')}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={playing ? `Pausar ${candidate.title}` : `Escuchar ${candidate.title}`}
                  onClick={() => onTogglePlay(candidate)}
                >
                  {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                </Button>
                <button
                  type="button"
                  onClick={() => onSelectSong(candidate)}
                  className="flex min-w-0 flex-1 flex-col text-left"
                >
                  <span className="truncate text-[13px] font-medium text-(--sp-ink-1)">{candidate.title}</span>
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
                  <Button type="button" variant="secondary" size="sm" onClick={() => onSelectSong(candidate)}>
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
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <div className="max-h-[18rem] shrink-0 overflow-y-auto pr-1">{songListContent}</div>

        {song ? (
          <Surface level="z1" radius="control" className="flex flex-col gap-3 px-4 py-3">
            <div className="flex items-center gap-4">
              <label htmlFor={`library-music-volume-${videoId}`} className="w-36 shrink-0 text-xs text-(--sp-ink-2)">
                Música <span className="font-mono text-(--sp-ink-1) tabular-nums">· {volumePercent} %</span>
              </label>
              <Slider
                id={`library-music-volume-${videoId}`}
                min={MUSIC_VOLUME_MIN_PERCENT}
                max={MUSIC_VOLUME_MAX_PERCENT}
                step={MUSIC_VOLUME_STEP_PERCENT}
                value={volumePercent}
                disabled={busy}
                onChange={(event) => onChangeVolume(Number(event.target.value))}
              />
            </div>
            <div className="flex items-center gap-4">
              <label htmlFor={`library-game-volume-${videoId}`} className="w-36 shrink-0 text-xs text-(--sp-ink-2)">
                Juego <span className="font-mono text-(--sp-ink-1) tabular-nums">· {gameVolumePercent} %</span>
              </label>
              <Slider
                id={`library-game-volume-${videoId}`}
                min={GAME_VOLUME_MIN_PERCENT}
                max={GAME_VOLUME_MAX_PERCENT}
                step={GAME_VOLUME_STEP_PERCENT}
                value={gameVolumePercent}
                disabled={busy}
                onChange={(event) => onChangeGameVolume(Number(event.target.value))}
              />
            </div>
          </Surface>
        ) : null}

        {currentSongId || song ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={busy || !song}
            onClick={onClearMusic}
          >
            Quitar música
          </Button>
        ) : null}

        <Surface level="z1" radius="control" asChild>
          <details className="group px-4 py-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-(--sp-ink-1) marker:hidden">
              <span>Ajustes del vídeo</span>
              <ChevronDown aria-hidden className="size-4 text-(--sp-ink-3) transition-transform duration-150 group-open:rotate-180" />
            </summary>
            <dl className="mt-2.5 grid gap-x-6 gap-y-1.5 text-[13px]">
              {briefItems.map((item) => (
                <div key={item.label} className="flex min-w-0 flex-wrap gap-x-1.5">
                  <dt className="shrink-0 text-(--sp-ink-3)">{item.label}:</dt>
                  <dd className="min-w-0 break-words text-(--sp-ink-1)">{item.value}</dd>
                </div>
              ))}
            </dl>
          </details>
        </Surface>
      </div>

      <div className="flex shrink-0 flex-col gap-3">
        {error ? (
          <p role="alert" className="text-[13px] text-(--sp-danger)">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="primary"
            className="w-full sm:w-auto"
            disabled={!ready}
            loading={busy}
            loadingText="Aplicando música…"
            onClick={onApply}
          >
            <Music aria-hidden /> Aplicar música
          </Button>
        </DialogFooter>
      </div>
    </>
  );
}
