'use client';

import type { ReactNode } from 'react';
import { HelpCircle } from 'lucide-react';
import type { Play, ScoreComponent } from '@/lib/api/types';
import { formatDecimal } from '@/lib/format';
import { formatKillSpan, formatPlayScore, scoreComponentLabel } from '@/lib/produce/play-details';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { StatusTag } from '@/components/studio/status-tag';

function sortedComponents(components: readonly ScoreComponent[]): ScoreComponent[] {
  return [...components].sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
}

function signedPoints(points: number): string {
  const prefix = points > 0 ? '+' : '';
  return `${prefix}${formatDecimal(points, 2)}`;
}

export function PlayScorePopover({ play }: { play: Play }): ReactNode {
  if (play.score === undefined) return null;
  const displayScore = play.personalScore ?? play.score;
  const personalDelta = play.personalScore !== undefined ? play.personalScore - play.score : 0;
  const components = play.scoreComponents ? sortedComponents(play.scoreComponents) : [];
  const maxPoints = components.reduce((acc, item) => Math.max(acc, Math.abs(item.points)), 0.01);
  const decisive = play.reasons?.includes('decisive_round') === true;
  const span = play.killSpanSeconds !== undefined && play.killSpanSeconds > 0 ? formatKillSpan(play.killSpanSeconds) : null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Por qué esta puntuación"
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-1',
            'font-mono text-meta font-semibold tabular-nums text-fg-2 transition-colors duration-(--dur-fast) ease-standard',
            'hover:border-border-strong hover:bg-surface-3 hover:text-fg-1',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          )}
        >
          <span>{formatPlayScore(displayScore)}</span>
          <HelpCircle aria-hidden className="size-3 text-fg-3" />
          <span className="font-sans font-medium text-fg-3">Por qué</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 border-b border-border-subtle pb-2">
            <span className="font-display text-body-sm font-semibold text-fg-1">Puntuación</span>
            <span className="font-mono text-body-sm font-bold tabular-nums text-fg-1">{formatPlayScore(displayScore)}</span>
          </div>
          {personalDelta !== 0 ? (
            <div className="flex items-center justify-between gap-2 rounded-md bg-surface-2 px-2 py-1 text-meta">
              <span className="text-fg-2">Base {formatPlayScore(play.score)}</span>
              <span className={cn('font-mono tabular-nums', personalDelta > 0 ? 'text-primary' : 'text-destructive')}>
                Personal {signedPoints(personalDelta)}
              </span>
            </div>
          ) : null}
          {decisive || span ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {decisive ? <StatusTag tone="primary">Ronda decisiva</StatusTag> : null}
              {span ? <span className="text-meta text-fg-3">Kills en {span}</span> : null}
            </div>
          ) : null}
          {components.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {components.map((item) => {
                const widthPct = Math.max(6, Math.round((Math.abs(item.points) / maxPoints) * 100));
                const positive = item.points >= 0;
                return (
                  <li key={item.code} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-meta">
                      <span className="truncate text-fg-2">{scoreComponentLabel(item.code)}</span>
                      <span className={cn('shrink-0 font-mono tabular-nums', positive ? 'text-fg-1' : 'text-destructive')}>
                        {signedPoints(item.points)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn('h-full rounded-full', positive ? 'bg-primary' : 'bg-destructive')}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-meta text-fg-3">Desglose no disponible para esta partida.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
