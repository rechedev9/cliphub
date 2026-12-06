'use client';

import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Kbd } from '@/components/streams/kbd';
import { MomentEdgesEditor } from '@/components/streams/moment-edges-editor';
import type { StreamClipRange, StreamPlay } from '@/lib/api/streams';
import { suggestedCut, type MomentEdge } from '@/lib/streams/moment-edges';
import { MOMENTS_KEY } from '@/lib/streams/moments-keys';
import { clipOutputDuration, formatStreamClock } from '@/lib/streams/plan';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { cn } from '@/lib/utils';

export function StreamClipEditor({
  clips,
  plays,
  sourceDuration,
  selectedClipId,
  shortcutClipId,
  onChange,
  onSelect,
  onRemove,
  onNudgeEdge,
  onSuggest,
  disabled,
  onPlay,
}: {
  clips: StreamClipRange[];
  plays: readonly StreamPlay[];
  sourceDuration: number;
  selectedClipId: string | null;
  shortcutClipId: string | null;
  onChange: (clips: StreamClipRange[]) => void;
  onSelect: (clip: StreamClipRange) => void;
  onRemove: (clip: StreamClipRange) => void;
  onNudgeEdge: (change: { clipId: string; edge: MomentEdge; delta: number }) => void;
  onSuggest: (clip: StreamClipRange) => void;
  disabled: boolean;
  onPlay: () => void;
}): ReactNode {
  const updateClip = (id: string, patch: Partial<StreamClipRange>) =>
    onChange(clips.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  if (clips.length === 0) {
    return (
      <p className="rounded-[var(--sp-radius-control)] border border-dashed border-(--sp-hairline) p-3.5 text-center text-xs text-(--sp-ink-2)">
        {sourceDuration > 0
          ? 'Muévete por la línea de tiempo y pulsa «Marcar momento aquí» para quedarte con esa parte.'
          : 'Espera a que cargue el vídeo original antes de añadir momentos.'}
      </p>
    );
  }

  const index = Math.max(
    0,
    clips.findIndex((clip) => clip.id === selectedClipId),
  );
  const clip = clips[index];
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Momento seleccionado">
        <ClipCard
          key={clip.id}
          clip={clip}
          index={index}
          canSuggest={suggestedCut({ clips, clipId: clip.id, plays, sourceDuration }) !== null}
          selected={clip.id === selectedClipId}
          removeShortcut={clip.id === shortcutClipId}
          disabled={disabled}
          onSelect={() => onSelect(clip)}
          onRemove={() => onRemove(clip)}
          onClipChange={(patch) => updateClip(clip.id, patch)}
          onNudge={(change) => onNudgeEdge({ clipId: clip.id, ...change })}
          onSuggest={() => onSuggest(clip)}
          onPlay={onPlay}
        />
      </ul>
    </div>
  );
}

function ClipCard({
  clip,
  index,
  canSuggest,
  selected,
  removeShortcut,
  disabled,
  onSelect,
  onRemove,
  onClipChange,
  onNudge,
  onSuggest,
  onPlay,
}: {
  clip: StreamClipRange;
  index: number;
  canSuggest: boolean;
  selected: boolean;
  removeShortcut: boolean;
  disabled: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onClipChange: (patch: Partial<StreamClipRange>) => void;
  onNudge: (change: { edge: MomentEdge; delta: number }) => void;
  onSuggest: () => void;
  onPlay: () => void;
}): ReactNode {
  const number = String(index + 1).padStart(2, '0');
  return (
    <li
      className={cn(
        'flex flex-col gap-2.5 rounded-[var(--sp-radius-card)] border p-3.5 transition-colors duration-150',
        selected
          ? 'border-white/30 bg-(--sp-surface-elevated) shadow-(--sp-rim-light-subtle)'
          : 'border-(--sp-hairline) bg-(--sp-surface-card)',
      )}
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/50"
        >
          <span
            aria-hidden
            className={cn(
              'grid size-7 shrink-0 place-items-center rounded-[var(--sp-radius-control)] border text-xs font-semibold tabular-nums',
              selected
                ? 'border-(--sp-brand-pulse) bg-(--sp-brand-pulse) text-white'
                : 'border-(--sp-brand-pulse)/45 text-(--sp-brand-pulse)',
            )}
          >
            {number}
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-display text-xs font-semibold text-(--sp-ink-1)">
              {clip.title?.trim() || `Momento ${index + 1}`}
            </span>
            <span className="truncate text-[11px] tabular-nums text-(--sp-ink-3)">
              {formatStreamClock(clip.start_seconds)} → {formatStreamClock(clip.end_seconds)}
              {formatStreamClock(clipOutputDuration(clip)) === formatStreamClock(clip.end_seconds - clip.start_seconds)
                ? null
                : ` · ${formatStreamClock(clipOutputDuration(clip))} con el cambio de velocidad`}
            </span>
          </span>
        </button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Quitar momento ${number}`}
          aria-keyshortcuts={removeShortcut ? 'Delete' : undefined}
        >
          <Trash2 aria-hidden />
          Quitar
          {removeShortcut ? <Kbd>{MOMENTS_KEY.remove}</Kbd> : null}
        </Button>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${clip.id}-title`} className="text-xs font-medium text-(--sp-ink-2)">
          Nombre del momento
        </label>
        <Input
          id={`${clip.id}-title`}
          value={clip.title ?? ''}
          disabled={disabled}
          onChange={(e) => onClipChange({ title: e.target.value })}
          placeholder={`Momento ${index + 1}`}
        />
      </div>

      <MomentEdgesEditor start={clip.start_seconds} end={clip.end_seconds} disabled={disabled} onNudge={onNudge} />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={disabled} onClick={onPlay}>
          Ver este momento
        </Button>
        {canSuggest ? (
          <Button variant="ghost" size="sm" disabled={disabled} onClick={onSuggest}>
            Volver a los bordes de la jugada
          </Button>
        ) : null}
      </div>
    </li>
  );
}
