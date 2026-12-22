'use client';

import type { ReactNode } from 'react';
import { withFullDemoRounds, type FullDemoOptions } from '@/lib/full-demo-plan';
import { toggleRound } from '@/lib/produce/full-demo-rounds';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';

export function FullDemoRounds({
  options,
  rounds,
  onChange,
}: {
  options: FullDemoOptions;
  rounds: readonly number[];
  onChange: (options: FullDemoOptions) => void;
}): ReactNode {
  const chosen = options.rounds ?? [];
  const shown = [...new Set([...rounds, ...chosen])].toSorted((a, b) => a - b);
  return (
    <div role="group" aria-label="Rondas del vídeo" className="flex min-w-0 flex-wrap gap-1.5">
      <RoundButton pressed={chosen.length === 0} onClick={() => onChange(withFullDemoRounds(options, null))}>
        Todas
      </RoundButton>
      {shown.map((round) => (
        <RoundButton
          key={round}
          label={`Ronda ${round}`}
          pressed={chosen.includes(round)}
          onClick={() => onChange(withFullDemoRounds(options, toggleRound({ chosen, round, all: rounds })))}
        >
          {round}
        </RoundButton>
      ))}
    </div>
  );
}

function RoundButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label?: string;
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'h-8 min-w-9 rounded-[var(--sp-radius-control)] border px-2.5 text-xs font-semibold tabular-nums transition-colors disabled:opacity-50',
        pressed
          ? 'border-(--sp-brand-pulse)/70 bg-(--sp-surface-elevated) text-(--sp-ink-1)'
          : 'border-(--sp-hairline-strong) text-(--sp-ink-2) hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
        DS_FOCUS_RING,
      )}
    >
      {children}
    </button>
  );
}
