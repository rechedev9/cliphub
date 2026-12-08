'use client';

import Link from 'next/link';
import { Radar } from 'lucide-react';
import type { Play, PlaySide } from '@/lib/api/types';
import { canPreviewPlay2D, playReplayHref } from '@/lib/analysis/replay-link';
import { currentEdition } from '@/lib/edition-routes';
import { Button } from '@/components/ui/button';
import { PlayThumbnail } from './play-thumbnail';
import { playDescription, playSourceRange } from '@/lib/produce/play-details';
import { estimatedPlaySeconds } from '@/lib/produce/short-selection';
import { FORMAT_TONE, type FormatTone } from '@/components/studio/format-tone';
import { StatusTag } from '@/components/studio/status-tag';
import { cn } from '@/lib/utils';
import { playTitle, type RoundOrdinal } from '@/lib/produce/round-ordinals';
import { PlayScorePopover } from './play-score-popover';
import { SelectionMark } from './selection-mark';

/** The side shows as a stripe on the card's edge and a label in the same colour. */
const SIDE_STRIPE: Readonly<Record<PlaySide, string>> = { CT: 'bg-side-ct', T: 'bg-side-t' };
const SIDE_LABEL: Readonly<Record<PlaySide, string>> = { CT: 'text-side-ct', T: 'text-side-t' };
/** The tick sits on the solid format colour, so it takes that colour's foreground. */
const TICK_TEXT: Readonly<Record<FormatTone, string>> = {
  short: 'text-format-short-foreground',
  full: 'text-format-full-foreground',
  stream: 'text-format-stream-foreground',
  summary: 'text-format-summary-foreground',
};
/** From a 4K the kill count takes the format colour. */
const STANDOUT_KILLS = 4;

export type PlayRowProps = {
  play: Play;
  selected: boolean;
  /** 1-based position of this play in the reel, or null when it is not picked. */
  reelPosition: number | null;
  /** Set when the round has several plays, so repeated rows stay distinguishable. */
  ordinal?: RoundOrdinal;
  /** Name of the player whose chosen play happens at the same time; the row cannot be picked. */
  clashWith?: string;
  /** Why Elegir automáticamente picked the play; shown while it stays selected. */
  note?: string;
  /** The format colour of the flow: it marks the selected card. */
  tone?: FormatTone;
  onToggle: () => void;
  onPreview2D?: () => void;
};

/** A selectable play card; each selected card shows its output position. */
export function PlayRow({ play, selected, reelPosition, ordinal, clashWith, note, tone = 'short', onToggle, onPreview2D }: PlayRowProps) {
  const blocked = !selected && clashWith !== undefined;
  const toneClasses = FORMAT_TONE[tone];
  const canPreview = currentEdition() === 'desktop' && canPreviewPlay2D(play);
  return (
    <div
      className={cn(
        'group/play relative flex w-full items-center gap-1 overflow-hidden rounded-lg border pr-2',
        'transition-colors duration-(--dur-fast) ease-standard',
        selected ? 'border-border-strong bg-surface-3' : 'border-border-subtle bg-surface-2 hover:bg-surface-3',
        blocked && 'opacity-70 hover:bg-surface-2',
      )}
    >
      {play.side ? <span aria-hidden className={cn('absolute inset-y-0 left-0 w-1', SIDE_STRIPE[play.side])} /> : null}
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={selected}
        disabled={blocked}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2.5 pl-3 text-left',
          'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
          blocked && 'cursor-not-allowed',
        )}
      >
        <SelectionMark selected={selected} className={cn('size-5 rounded-md', selected && cn(toneClasses.bg, 'border-transparent', TICK_TEXT[tone]))} />
        {play.side ? (
          <span className={cn('w-5 shrink-0 font-mono text-meta font-semibold', SIDE_LABEL[play.side])}>{play.side}</span>
        ) : null}
        {play.thumbnailUrl ? <PlayThumbnail play={play} compact className="hidden h-9 w-16 rounded-md @[30rem]/reel:flex" /> : null}

        {/* min-w-0 lets the meta shrink instead of forcing horizontal scroll. */}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn('truncate font-display text-body-sm font-semibold', selected ? 'text-fg-1' : 'text-fg-2')}>
            {playTitle(play, ordinal)}
          </span>
          <span className="text-meta text-fg-3">{playDescription(play)}</span>
          {blocked ? (
            <span className="text-meta text-fg-3">A la vez que la jugada elegida de {clashWith}</span>
          ) : null}
          {note && selected ? <span className="text-meta text-fg-2">{note}</span> : null}
          {playSourceRange(play) ? (
            <span title="Minuto y segundo de la demo en que empieza y acaba la jugada" className="text-meta text-fg-3">
              En la demo, de <span className="font-mono">{playSourceRange(play)}</span>
            </span>
          ) : null}
        </span>

        <span className="ml-auto flex shrink-0 flex-col items-end tabular-nums">
          {play.death ? null : (
            <span className="flex items-center gap-2">
              {play.kills >= 5 ? <StatusTag tone="primary">ACE</StatusTag> : null}
              <span className={cn('font-mono text-title font-semibold', play.kills >= STANDOUT_KILLS ? toneClasses.text : 'text-fg-1')}>{play.kills}K</span>
            </span>
          )}
          <span className="text-meta text-fg-3">
            {reelPosition !== null ? <span className="hidden @[26rem]/reel:inline">#{String(reelPosition).padStart(2, '0')} · </span> : null}
            {Math.round(estimatedPlaySeconds(play))} s
          </span>
        </span>
      </button>
      {play.score !== undefined ? <PlayScorePopover play={play} /> : null}
      {canPreview && onPreview2D !== undefined ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onPreview2D}
          title="Ver jugada en 2D"
          className="shrink-0 text-fg-2 hover:text-fg-1"
        >
          <Radar aria-hidden />
          Ver en 2D
        </Button>
      ) : null}
      {canPreview && onPreview2D === undefined ? (
        <Button asChild variant="ghost" size="xs" title="Ver jugada en 2D" className="shrink-0 text-fg-2 hover:text-fg-1">
          <Link href={playReplayHref(play)}>
            <Radar aria-hidden />
            Ver en 2D
          </Link>
        </Button>
      ) : null}
    </div>
  );
}

