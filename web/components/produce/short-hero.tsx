import type { ReactNode } from 'react';
import type { Play } from '@/lib/api/types';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ds/surface';
import { HintButton } from './short-actions';

const DEATH_BAR_PERCENT = 50;
const MAX_KILLS = 5;
const MANY_PLAYS = 24;

export type ShortHeroProps = {
  title: string;
  plays: readonly Play[];
  count: string;
  duration: string;
  overNotice: string | null;
  onOverNotice: () => void;
  notices?: ReactNode;
  children?: ReactNode;
};

export function ShortHero({ title, plays, count, duration, overNotice, onOverNotice, notices, children }: ShortHeroProps): ReactNode {
  return (
    <Surface level="z2" radius="card" aria-labelledby="short-hero-title" className="flex min-w-0 flex-col gap-4 px-4 py-4">
      <h1 id="short-hero-title" className="wrap-anywhere text-[20px] leading-tight font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
        {title}
      </h1>
      {plays.length > 0 ? <PlayBars plays={plays} /> : null}
      <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold tabular-nums text-(--sp-ink-1)">
        <span>{count}</span>
        <span aria-hidden className="text-(--sp-ink-3)">·</span>
        <span className={cn(overNotice !== null && 'text-(--sp-warning)')}>{duration}</span>
      </p>
      {overNotice ? <HintButton tone="warning" onClick={onOverNotice}>{overNotice}</HintButton> : null}
      {notices}
      {children}
    </Surface>
  );
}

function barPercent(play: Play): number {
  if (play.death) return DEATH_BAR_PERCENT;
  return (Math.min(MAX_KILLS, Math.max(1, play.kills)) / MAX_KILLS) * 100;
}

function PlayBars({ plays }: { plays: readonly Play[] }): ReactNode {
  return (
    <ol aria-label="Jugadas elegidas" className={cn('flex min-w-0 items-stretch', plays.length > MANY_PLAYS ? 'gap-px' : 'gap-1.5')}>
      {plays.map((play) => (
        <li key={play.id} className="@container flex max-w-16 min-w-0 flex-1 flex-col gap-1">
          <span className="sr-only">
            {`Ronda ${play.round}`} · {play.death ? 'Muerte' : `${play.kills}K`}
          </span>
          <span aria-hidden className="flex h-20 flex-col justify-end">
            <span
              className="flex min-h-1 justify-center overflow-hidden rounded-[4px] bg-(--sp-ink-2) pt-0.5 text-[11px] leading-none font-semibold text-(--sp-canvas)"
              style={{ height: `${barPercent(play)}%` }}
            >
              {play.death ? null : <span className="hidden @[1.5rem]:inline">{`${play.kills}K`}</span>}
            </span>
          </span>
          <span aria-hidden className="hidden text-center font-mono text-[11px] text-(--sp-ink-2) @[1.75rem]:block">
            {`R${play.round}`}
          </span>
        </li>
      ))}
    </ol>
  );
}
