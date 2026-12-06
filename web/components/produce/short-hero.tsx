import type { ReactNode } from 'react';
import type { PlaySide } from '@/lib/api/types';
import { formatClock, type SelectionCue } from '@/lib/produce/short-selection';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ds/surface';

export type ShortHeroTone = 'short' | 'full' | 'stream' | 'summary';

const SIDE_STRIPE: Readonly<Record<PlaySide, string>> = { CT: 'bg-side-ct', T: 'bg-side-t' };
const ROOM_LABEL_MIN_SECONDS = 6;

export type ShortHeroProps = {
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
      <Filmstrip cues={cues} totalSeconds={totalSeconds} targetSeconds={targetSeconds} />
      {overNotice ? <p className="text-xs text-(--sp-warning)">{overNotice}</p> : null}
      {notices ? <div className="flex flex-col gap-1.5">{notices}</div> : null}
    </Surface>
  );
}

function Filmstrip({
  cues,
  totalSeconds,
  targetSeconds,
}: {
  cues: readonly SelectionCue[];
  totalSeconds: number;
  targetSeconds: number | null;
}): ReactNode {
  const room = targetSeconds === null ? 0 : Math.max(0, Math.round(targetSeconds - totalSeconds));
  const label =
    cues.length === 0
      ? 'Ninguna jugada elegida todavía'
      : `${cues.length} ${cues.length === 1 ? 'jugada' : 'jugadas'} en orden, ${formatClock(totalSeconds)}`;
  return (
    <div role="img" aria-label={label} className="flex h-8 min-w-0 gap-1">
      {cues.map((cue, index) => (
        <span
          key={cue.play.id}
          style={{ flex: `${cue.seconds} 1 0` }}
          className="@container relative flex min-w-1 items-center overflow-hidden whitespace-nowrap rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) pr-2 pl-2.5 text-xs font-semibold tabular-nums text-(--sp-ink-1)"
        >
          <span
            aria-hidden
            className={cn('absolute inset-y-0 left-0 w-1', cue.play.side ? SIDE_STRIPE[cue.play.side] : 'bg-(--sp-brand-pulse)')}
          />
          <span>
            {index + 1}
            {cue.play.death ? null : <span className="hidden text-(--sp-ink-2) @[2.75rem]:inline">{` · ${cue.play.kills}K`}</span>}
          </span>
        </span>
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
  );
}
