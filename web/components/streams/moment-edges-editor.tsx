'use client';

import type { ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { formatStreamClock } from '@/lib/streams/plan';
import type { MomentEdge } from '@/lib/streams/moment-edges';
import { Button } from '@/components/ds/button';

export function MomentEdgesEditor({
  start,
  end,
  disabled,
  onNudge,
}: {
  start: number;
  end: number;
  disabled: boolean;
  onNudge: (change: { edge: MomentEdge; delta: number }) => void;
}): ReactNode {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <EdgeStepper
        label="Inicio"
        value={start}
        disabled={disabled}
        onStep={(delta) => onNudge({ edge: 'start', delta })}
      />
      <EdgeStepper
        label="Final"
        value={end}
        disabled={disabled}
        onStep={(delta) => onNudge({ edge: 'end', delta })}
      />
    </div>
  );
}

function EdgeStepper({
  label,
  value,
  disabled,
  onStep,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onStep: (delta: number) => void;
}): ReactNode {
  const lower = label.toLowerCase();
  return (
    <div className="flex items-center justify-between gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) px-2.5 py-1.5">
      <span className="text-xs text-(--sp-ink-2)">
        {label}{' '}
        <span className="font-medium tabular-nums text-(--sp-ink-1)">{formatStreamClock(value)}</span>
      </span>
      <span className="flex items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={`Adelantar ${lower} un segundo`}
          onClick={() => onStep(-1)}
        >
          <Minus aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label={`Atrasar ${lower} un segundo`}
          onClick={() => onStep(1)}
        >
          <Plus aria-hidden />
        </Button>
      </span>
    </div>
  );
}
