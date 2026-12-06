'use client';

import { useMemo, type ReactNode } from 'react';
import type { StreamEditPlan } from '@/lib/api/streams';
import { streamCreativeBrief } from '@/lib/streams/brief';
import { streamBlockerHint, type StreamStep } from '@/lib/streams/editor';
import type { StreamShort } from '@/lib/streams/groups';
import { ShortAdjustments } from '@/components/streams/moment-adjustments';
import { StreamReviewList } from '@/components/streams/stream-review-list';
import { Button } from '@/components/ds/button';

export function StreamReviewStep({
  plan,
  shorts,
  selectedShortId,
  musicLabel,
  blocker,
  rangesIssue,
  canPlay,
  busy,
  onNavigate,
  onSelectShort,
  onPlaySelected,
  onPlanChange,
}: {
  plan: StreamEditPlan;
  shorts: StreamShort[];
  selectedShortId: string | null;
  musicLabel: string;
  blocker: StreamStep | null;
  rangesIssue: string | null;
  canPlay: boolean;
  busy: boolean;
  onNavigate: (step: StreamStep) => void;
  onSelectShort: (short: StreamShort) => void;
  onPlaySelected: () => void;
  onPlanChange: (plan: StreamEditPlan) => void;
}): ReactNode {
  const briefItems = useMemo(() => streamCreativeBrief(plan, musicLabel), [plan, musicLabel]);
  return (
    <>
      <p className="text-xs text-(--sp-ink-2)">
        Revisa cada Short antes de exportar. Se guardará un vídeo por Short: junta momentos para que salgan en el mismo.
      </p>
      {blocker ? (
        <Button variant="secondary" size="sm" className="h-auto whitespace-normal py-2 text-left" onClick={() => onNavigate(blocker)}>
          {rangesIssue || streamBlockerHint(plan)}
        </Button>
      ) : null}
      <StreamReviewList
        plan={plan}
        shorts={shorts}
        selectedShortId={selectedShortId}
        disabled={busy}
        onSelect={onSelectShort}
        onPlanChange={onPlanChange}
      />
      <Button variant="secondary" size="sm" disabled={!canPlay} onClick={onPlaySelected}>
        Ver este Short
      </Button>
      {selectedShortId ? (
        <ShortAdjustments plan={plan} shortId={selectedShortId} disabled={busy} onPlanChange={onPlanChange} />
      ) : null}
      <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
        <summary className="cursor-pointer select-none text-xs font-medium text-(--sp-ink-2)">
          Detalles de la exportación
        </summary>
        <dl className="mt-3 grid grid-cols-1 gap-2 text-xs">
          {briefItems.map((item) => (
            <div key={item.label} className="flex items-baseline justify-between gap-3 border-t border-(--sp-hairline) pt-2 first:border-t-0 first:pt-0">
              <dt className="text-(--sp-ink-3)">{item.label}</dt>
              <dd className="text-right font-medium text-(--sp-ink-1)">{item.value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
