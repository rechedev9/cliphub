'use client';

import type { ReactNode } from 'react';
import { Music } from 'lucide-react';
import { Button } from '@/components/ds/button';
import { Slider } from '@/components/ds/slider';
import { Surface } from '@/components/ds/surface';

const WAVE_BARS = Array.from(
  { length: 40 },
  (_, i) => 6 + Math.round(Math.abs(Math.sin(i * 1.7) * 18 + Math.cos(i * 0.6) * 4)),
);

export const MUSIC_VOLUME = { min: 5, max: 100, step: 5, default: 100 } as const;
export const GAME_VOLUME_MIN = 0;

export type MusicCardTone = 'short' | 'full' | 'stream' | 'summary';

export type MusicCardProps = {
  title?: string;
  tone?: MusicCardTone;
  decided: boolean;
  songTitle: string | null;
  musicVolume: number;
  gameVolume: number;
  busy: boolean;
  onOpenPicker: () => void;
  onChooseNone: () => void;
  onClear: () => void;
  onVolumeChange: (volume: number) => void;
  onGameVolumeChange: (volume: number) => void;
};

export function MusicCard({ title = 'Música', ...props }: MusicCardProps): ReactNode {
  return (
    <Surface level="z3" radius="card" aria-label={title} className="flex flex-col gap-3 p-3.5">
      <h2 className="text-[13px] font-semibold text-(--sp-ink-1)">{title}</h2>
      <MusicDecision {...props} />
    </Surface>
  );
}

function MusicDecision({
  decided,
  songTitle,
  musicVolume,
  gameVolume,
  busy,
  onOpenPicker,
  onChooseNone,
  onClear,
  onVolumeChange,
  onGameVolumeChange,
}: MusicCardProps): ReactNode {
  if (decided && songTitle) {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-2.5">
            <span
              aria-hidden
              className="grid size-9 shrink-0 place-items-center rounded-[var(--sp-radius-control)] border border-(--sp-brand-pulse)/45 bg-(--sp-brand-pulse)/15 text-(--sp-brand-pulse)"
            >
              <Music className="size-4" />
            </span>
            <p title={songTitle} className="line-clamp-2 min-w-0 wrap-anywhere text-[13px] font-semibold text-(--sp-ink-1)">
              {songTitle}
            </p>
          </div>
          <div className="ml-auto flex shrink-0 gap-1">
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onOpenPicker}>
              Cambiar
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClear}>
              Quitar
            </Button>
          </div>
        </div>
        <div aria-hidden className="flex h-6 items-center gap-0.5 overflow-hidden">
          {WAVE_BARS.map((height, index) => (
            <span key={index} style={{ height }} className="w-0.5 shrink-0 rounded-full bg-(--sp-brand-pulse)/70" />
          ))}
        </div>
        <div className="flex flex-col gap-2.5 border-t border-(--sp-hairline) pt-3">
          <div className="flex min-w-0 items-center gap-3">
            <label htmlFor="music-volume" className="w-24 shrink-0 text-xs text-(--sp-ink-2)">
              Música <span className="font-mono text-(--sp-ink-1) tabular-nums">· {musicVolume} %</span>
            </label>
            <Slider
              id="music-volume"
              min={MUSIC_VOLUME.min}
              max={MUSIC_VOLUME.max}
              step={MUSIC_VOLUME.step}
              value={musicVolume}
              disabled={busy}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
            />
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <label htmlFor="game-volume" className="w-24 shrink-0 text-xs text-(--sp-ink-2)">
              Juego <span className="font-mono text-(--sp-ink-1) tabular-nums">· {gameVolume} %</span>
            </label>
            <Slider
              id="game-volume"
              min={GAME_VOLUME_MIN}
              max={MUSIC_VOLUME.max}
              step={MUSIC_VOLUME.step}
              value={gameVolume}
              disabled={busy}
              onChange={(e) => onGameVolumeChange(Number(e.target.value))}
            />
          </div>
        </div>
      </div>
    );
  }

  if (decided) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-medium text-(--sp-ink-2)">Sin música</p>
        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onOpenPicker} className="self-start">
          <Music className="size-3.5 shrink-0" aria-hidden />
          Elegir un tema
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={onOpenPicker}
          className="flex-1"
        >
          <Music className="size-3.5 shrink-0" aria-hidden />
          Elegir un tema
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onChooseNone}>
          Sin música
        </Button>
      </div>
    </div>
  );
}
