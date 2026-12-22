'use client';

import { type ReactNode } from 'react';
import type { StreamEditPlan } from '@/lib/api/streams';
import type { StreamShort } from '@/lib/streams/groups';
import { ShortAdjustments } from '@/components/streams/moment-adjustments';
import { StreamReviewList } from '@/components/streams/stream-review-list';
import { Button } from '@/components/ds/button';

export function StreamShortsSettings({
  plan,
  shorts,
  selectedShortId,
  busy,
  loop,
  onLoopChange,
  onPlayAll,
  onSelectShort,
  onPlanChange,
}: {
  plan: StreamEditPlan;
  shorts: readonly StreamShort[];
  selectedShortId: string | null;
  busy: boolean;
  loop: boolean;
  onLoopChange: (loop: boolean) => void;
  onPlayAll: () => void;
  onSelectShort: (short: StreamShort) => void;
  onPlanChange: (plan: StreamEditPlan) => void;
}): ReactNode {
  if (shorts.length === 0) return null;
  return (
    <details
      id="stream-shorts"
      className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3"
    >
      <summary className="cursor-pointer select-none font-display text-xs font-semibold text-(--sp-ink-1)">
        Cada Short · juntar, velocidad, sonido y textos
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        <StreamReviewList
          plan={plan}
          shorts={shorts}
          selectedShortId={selectedShortId}
          disabled={busy}
          onSelect={onSelectShort}
          onPlanChange={onPlanChange}
        />
        <div className="flex flex-wrap items-center gap-3">
          {shorts.length > 1 ? (
            <Button variant="secondary" size="sm" disabled={busy} onClick={onPlayAll}>
              Ver todos seguidos
            </Button>
          ) : null}
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-(--sp-ink-2)">
            <input
              type="checkbox"
              className="size-4 accent-(--sp-cta-bg)"
              checked={loop}
              onChange={(event) => onLoopChange(event.target.checked)}
            />
            Repetir la vista previa
          </label>
        </div>
        {selectedShortId ? (
          <ShortAdjustments plan={plan} shortId={selectedShortId} disabled={busy} onPlanChange={onPlanChange} />
        ) : null}
      </div>
    </details>
  );
}
