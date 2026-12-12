import type { ReactNode } from 'react';
import { Crosshair } from 'lucide-react';
import { formatClock, type SelectionCue } from '@/lib/produce/short-selection';
import { playClock, playDescription } from '@/lib/produce/play-details';
import { playTitle, type RoundOrdinal } from '@/lib/produce/round-ordinals';
import { Surface } from '@/components/ds/surface';

const STORYBOARD_TITLE = 'Guion del Short';
const EMPTY_HINT = 'Las jugadas elegidas aparecen aquí en el orden en que saldrán.';

export function ShortStoryboard({
  cues,
  ordinals,
  title = STORYBOARD_TITLE,
  videoLabel = 'Short',
  batch = false,
}: {
  cues: SelectionCue[];
  ordinals: ReadonlyMap<string, RoundOrdinal>;
  title?: string;
  videoLabel?: string;
  batch?: boolean;
}): ReactNode {
  const heading = batch ? 'Shorts del lote' : title;
  return (
    <Surface level="z2" radius="card" aria-label={heading} className="flex w-full min-w-0 flex-col gap-2.5 p-3.5">
      <h2 className="text-[13px] font-semibold text-(--sp-ink-1)">{heading}</h2>
      {cues.length === 0 ? (
        <p className="text-xs text-(--sp-ink-3)">{EMPTY_HINT}</p>
      ) : (
        <ol
          className="flex max-h-56 flex-col gap-1.5 overflow-y-auto overscroll-y-contain"
          tabIndex={0}
          aria-label="Jugadas en orden de salida"
        >
          {cues.map((cue, index) => (
            <li
              key={cue.play.id}
              className="flex items-center gap-3 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) px-2.5 py-1.5"
            >
              <span className="w-6 shrink-0 font-mono text-xs tabular-nums text-(--sp-ink-3)">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span title={playDescription(cue.play)} className="text-xs font-semibold text-(--sp-ink-1)">
                  <span className="whitespace-nowrap">{playTitle(cue.play, ordinals.get(cue.play.id))}</span>
                  {cue.play.startSeconds !== undefined ? (
                    <>
                      {' · '}
                      <span className="font-mono whitespace-nowrap text-(--sp-ink-2)">{playClock(cue.play.startSeconds)}</span>
                    </>
                  ) : null}
                </span>
                <span className="font-mono text-xs tabular-nums text-(--sp-ink-3)">
                  <span className="whitespace-nowrap">{videoLabel} {batch ? index + 1 : formatClock(cue.startAt)}</span> ·{' '}
                  <span className="whitespace-nowrap">{cue.seconds} s</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1 font-mono text-xs tabular-nums text-(--sp-ink-2)">
                <Crosshair aria-hidden className="size-3.5" />
                {cue.play.kills}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Surface>
  );
}
