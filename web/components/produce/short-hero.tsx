import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { canPreviewPlay2D } from '@/lib/analysis/replay-link';
import { PlayPreview2DDialog } from '@/components/clips/play-preview-2d-dialog';
import { Button } from '@/components/ds/button';
import type { Play, PlaySide } from '@/lib/api/types';
import { formatClock, type SelectionCue } from '@/lib/produce/short-selection';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ds/surface';

export type ShortHeroTone = 'short' | 'full' | 'stream' | 'summary';

const SIDE_STRIPE: Readonly<Record<PlaySide, string>> = { CT: 'bg-side-ct', T: 'bg-side-t' };
const ROOM_LABEL_MIN_SECONDS = 6;

export type ShortHeroProps = {
  undo?: () => void;
  onMove?: (from: number, to: number) => void;
  tone?: ShortHeroTone;
  title: string;
  meta: ReactNode;
  notices?: ReactNode;
  cues: readonly SelectionCue[];
  totalSeconds: number;
  targetSeconds: number | null;
  overNotice: string | null;
};

export function ShortHero({
  undo,
  onMove,
  title,
  meta,
  notices,
  cues,
  totalSeconds,
  targetSeconds,
  overNotice,
}: ShortHeroProps): ReactNode {
  const over = targetSeconds !== null && totalSeconds > targetSeconds;
  return (
    <Surface level="z2" radius="card" aria-labelledby="short-hero-title" className="flex min-w-0 flex-col gap-3.5 px-4 py-4">
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1">
          <h1 id="short-hero-title" className="wrap-anywhere text-[18px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
            {title}
          </h1>
          {meta ? <p className="wrap-anywhere text-xs text-(--sp-ink-2)">{meta}</p> : null}
        </div>
        <p className="flex items-baseline gap-2 tabular-nums">
          <span
            className={cn(
              'font-mono text-[22px] font-semibold leading-none tracking-[-0.02em]',
              over ? 'text-(--sp-warning)' : 'text-(--sp-ink-1)',
            )}
          >
            {formatClock(totalSeconds)}
          </span>
          <span className="text-xs text-(--sp-ink-2)">
            {targetSeconds === null ? 'aprox.' : `aprox. · objetivo ${formatClock(targetSeconds)}`}
          </span>
        </p>
      </div>
      {undo ? <Button variant="ghost" size="sm" className="self-start" onClick={undo}>Deshacer selección</Button> : null}
      <Filmstrip onMove={onMove} cues={cues} totalSeconds={totalSeconds} targetSeconds={targetSeconds} />
      {overNotice ? <p className="text-xs text-(--sp-warning)">{overNotice}</p> : null}
      {notices ? <div className="flex flex-col gap-1.5">{notices}</div> : null}
    </Surface>
  );
}

function Filmstrip({
  onMove,
  cues,
  totalSeconds,
  targetSeconds,
}: {
  onMove: ShortHeroProps['onMove'];
  cues: readonly SelectionCue[];
  totalSeconds: number;
  targetSeconds: number | null;
}): ReactNode {
  const dragged = useRef(false);
  const targetAt = (event: PointerEvent<HTMLButtonElement>) => {
    const row = event.currentTarget.parentElement;
    if (!row) return -1;
    const rect = row.getBoundingClientRect();
    if (event.clientY < rect.top - 10 || event.clientY > rect.bottom + 10) return -1;
    return Array.from(row.querySelectorAll('button')).findIndex((button) => {
      const bounds = button.getBoundingClientRect();
      return event.clientX >= bounds.left - 2 && event.clientX <= bounds.right + 2;
    });
  };
  const [over, setOver] = useState<number | null>(null);
  const movable = onMove !== undefined && cues.length > 1;
  const help = movable ? 'Arrastra o usa Alt + ← → para reordenar · Clic para ver en 2D' : 'Pasa el cursor para ver los tiempos';
  const [preview, setPreview] = useState<Play | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const current = cues.find((cue) => cue.play.id === active);
  const describe = (cue: SelectionCue) => [
    'Ronda ' + cue.play.round, 'De ' + formatClock(cue.startAt) + ' a ' + formatClock(cue.startAt + cue.seconds),
    cue.play.death ? 'Muerte' : cue.play.kills + 'K', cue.play.side, canPreviewPlay2D(cue.play) ? 'Ver en 2D' : null,
  ].filter(Boolean).join(' · ');
  const room = targetSeconds === null ? 0 : Math.max(0, Math.round(targetSeconds - totalSeconds));
  const label =
    cues.length === 0
      ? 'Ninguna jugada elegida todavía'
      : `${cues.length} ${cues.length === 1 ? 'tramo' : 'tramos'} en orden, ${formatClock(totalSeconds)}`;
  return (
    <>
      <div role="group" aria-label={label} className="flex min-w-0 gap-1 overflow-x-auto py-1">
        {cues.map((cue, index) => (
          <button
            type="button"
            key={cue.play.id}
            aria-label={describe(cue)}
            aria-disabled={!movable && !canPreviewPlay2D(cue.play)}
            aria-keyshortcuts={movable ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
            data-movable={movable || undefined}
            onPointerDown={(event) => {
              dragged.current = false;
              if (movable && event.isPrimary && event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const target = targetAt(event);
              if (target !== index) dragged.current = true;
              setOver(target);
            }}
            onPointerUp={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const target = targetAt(event);
              if (target !== index) dragged.current = true;
              if (target >= 0 && target !== index) onMove?.(index, target);
              setOver(null);
            }}
            onLostPointerCapture={() => setOver(null)}
            onKeyDown={(event) => {
              if (!movable || !event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
              event.preventDefault();
              onMove?.(index, index + (event.key === 'ArrowLeft' ? -1 : 1));
            }}
            data-over={over === index || undefined}
            onPointerEnter={() => setActive(cue.play.id)}
            onPointerLeave={() => setActive(null)}
            onFocus={() => setActive(cue.play.id)}
            onBlur={() => setActive(null)}
            onClick={(event) => {
              if (event.detail !== 0 && dragged.current) return;
              if (canPreviewPlay2D(cue.play)) setPreview(cue.play);
            }}
            style={{ flex: `${cue.seconds} 1 0` }}
            className="@container relative flex h-8 min-w-14 cursor-pointer data-over:border-(--sp-brand-pulse) data-over:bg-white/15 aria-disabled:cursor-default select-none data-movable:cursor-grab data-movable:touch-pan-y data-movable:active:cursor-grabbing hover:border-(--sp-brand-pulse) focus-visible:-outline-offset-2 items-center overflow-hidden whitespace-nowrap rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) pr-2 pl-2.5 text-xs font-semibold tabular-nums text-(--sp-ink-1)"
          >
            <span
              aria-hidden
              className={cn('absolute inset-y-0 left-0 w-1', cue.play.side ? SIDE_STRIPE[cue.play.side] : 'bg-(--sp-brand-pulse)')}
            />
            <span>
              R{cue.play.round}
              {cue.play.death ? null : <span className="hidden text-(--sp-ink-2) @[4rem]:inline">{` · ${cue.play.kills}K`}</span>}
            </span>
          </button>
        ))}
        {room > 0 ? (
          <span
            style={{ flex: `${room} 1 0` }}
            className="flex min-w-1 items-center overflow-hidden whitespace-nowrap rounded-[var(--sp-radius-control)] border border-dashed border-(--sp-hairline-strong) px-2 text-xs text-(--sp-ink-3)"
          >
            {room > ROOM_LABEL_MIN_SECONDS ? `Caben ${room} s más` : ''}
          </span>
        ) : null}
      </div>
      {cues.length > 0 ? <p className="text-xs text-(--sp-ink-2)">{current ? describe(current) : help}</p> : null}
      <PlayPreview2DDialog play={preview} open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }} />
    </>
  );
}
