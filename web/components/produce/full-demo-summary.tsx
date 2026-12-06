'use client';

import { useId, type ReactNode } from 'react';
import type { CreativeBriefItem } from '@/lib/reel-brief';
import { formatVideoDuration } from '@/lib/produce/full-demo-order';
import { fullDemoBlockerText, fullDemoWarningText, type FullDemoNotice } from '@/lib/produce/full-demo-notices';
import { ProduceBackButton } from '@/components/produce/produce-back-button';
import type { ProduceBack } from '@/components/produce/use-produce-back';
import { Surface } from '@/components/ds/surface';

type ActionProps = {
  planState: string | null;
  status: string;
  error: string | null;
  back: ProduceBack;
  cta: ReactNode;
};

export type FullDemoSummaryProps = Omit<ActionProps, 'back' | 'cta'> & {
  durationSeconds: number | null;
  roundCount: number;
  briefItems: readonly CreativeBriefItem[];
  blockers: readonly FullDemoNotice[];
  warnings: readonly FullDemoNotice[];
  assetBusy: boolean;
  back?: ProduceBack;
  cta?: ReactNode;
};

export function FullDemoSummary({
  durationSeconds,
  roundCount,
  briefItems,
  blockers,
  warnings,
  assetBusy,
}: FullDemoSummaryProps): ReactNode {
  const headingId = useId();
  const shownWarnings = [...new Set(warnings.map(fullDemoWarningText).filter((text) => text !== ''))];

  return (
    <aside aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
      <Surface level="z3" radius="card" className="flex items-baseline justify-between gap-3 px-4 py-3">
        <span className="text-xs font-medium text-(--sp-ink-2)">Rondas del vídeo</span>
        <span className="font-mono text-[28px] leading-none font-semibold tracking-tight text-(--sp-ink-1) tabular-nums">
          {roundCount > 0 ? String(roundCount) : 'Todas'}
        </span>
      </Surface>

      <div className="flex flex-col gap-2.5">
        <h2 id={headingId} className="text-[13px] font-semibold text-(--sp-ink-1)">
          Lo que se va a grabar
        </h2>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
          {briefItems.map((item) => (
            <div key={item.label} className="contents">
              <dt className="text-(--sp-ink-3)">{item.label}</dt>
              <dd className="min-w-0 font-medium break-words text-(--sp-ink-1)">{item.value}</dd>
            </div>
          ))}
          <dt className="text-(--sp-ink-3)">Duración</dt>
          <dd className="min-w-0 font-mono font-medium text-(--sp-ink-1) tabular-nums">
            {durationSeconds !== null ? `Unos ${formatVideoDuration(durationSeconds)}` : 'Se calcula al crear'}
          </dd>
        </dl>
      </div>

      {blockers.map((item, index) => (
        <p
          key={`${item.code}-${index}`}
          role="alert"
          className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 p-3 text-xs text-(--sp-danger)"
        >
          {fullDemoBlockerText(item)}
        </p>
      ))}
      {shownWarnings.map((text) => (
        <p key={text} className="text-xs text-(--sp-ink-2)">
          {text}
        </p>
      ))}
      {assetBusy ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          Subiendo y verificando el archivo…
        </p>
      ) : null}
    </aside>
  );
}

export function FullDemoActionBar({ planState, status, error, back, cta }: ActionProps): ReactNode {
  return (
    <div data-slot="produce-actions" className="flex flex-col gap-2.5">
      {error ? (
        <p
          role="alert"
          className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
        >
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-1">
        {planState ? <p className="text-xs font-medium text-(--sp-ink-1)">{planState}</p> : null}
        {status ? (
          <p role="status" className="text-xs text-(--sp-ink-2)">
            {status}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ProduceBackButton back={back} />
        <div className="min-w-0 flex-1">{cta}</div>
      </div>
    </div>
  );
}
