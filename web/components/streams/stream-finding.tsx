'use client';

import { useRef, type ReactNode } from 'react';
import type { StreamPlay } from '@/lib/api/streams';
import { tapeMarks, type FindingView } from '@/lib/streams/finding';
import { studioCount } from '@/lib/studio-language';
import { CreationLayout } from '@/components/ds/creation-layout';
import { OperationProgress } from '@/components/produce/workspace-status';

export function StreamFinding({
  stepper,
  heading,
  title,
  view,
  plays,
  durationSeconds,
  actions,
}: {
  stepper: ReactNode;
  heading: string;
  title: string;
  view: FindingView;
  plays: readonly StreamPlay[];
  durationSeconds: number;
  actions: ReactNode;
}): ReactNode {
  const reached = useRef(0);
  if (view.percent !== undefined) reached.current = Math.max(reached.current, view.percent);
  const percent = view.percent === undefined ? undefined : reached.current;
  const marks = tapeMarks(plays, durationSeconds);

  return (
    <CreationLayout stepper={stepper}>
      <div className="flex flex-col gap-5 pt-4">
        <div className="flex flex-col gap-1.5 text-center">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">{heading}</h1>
          <p className="truncate text-[13px] text-(--sp-ink-2)">{title}</p>
        </div>
        <div
          aria-hidden
          className="relative h-16 overflow-hidden rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-card)"
        >
          <span className="absolute inset-y-0 left-0 bg-(--sp-surface-elevated)" style={{ width: `${percent ?? 0}%` }} />
          {marks.map((mark) => (
            <span
              key={mark.id}
              title={mark.label}
              className="absolute inset-y-2 w-1 -translate-x-1/2 rounded-full bg-(--sp-brand-pulse)"
              style={{ left: `${mark.leftPercent}%` }}
            />
          ))}
        </div>
        <OperationProgress stage={view.stage} percent={percent} detail={view.detail} tone="brand" />
        <p role="status" className="min-h-5 text-center text-[13px] text-(--sp-ink-1)">
          {plays.length > 0 ? `${plays.length} ${studioCount(plays.length, 'jugada')}` : null}
        </p>
        <div className="flex justify-center">{actions}</div>
      </div>
    </CreationLayout>
  );
}
