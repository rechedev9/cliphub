'use client';

import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { FullDemoEstimate } from '@/lib/full-demo-plan';
import { approximateMinutes } from '@/lib/produce/full-demo-order';
import { formatBytes } from '@/lib/storage';
import { fullDemoBlockerText, fullDemoWarningText, type FullDemoNotice } from '@/lib/produce/full-demo-notices';
import { cn } from '@/lib/utils';
import { ProduceBackButton } from '@/components/produce/produce-back-button';
import type { ProduceBack } from '@/components/produce/use-produce-back';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

export type FullDemoSummaryProps = {
  title: string;
  meta: string;
  length: string | null;
  estimate: FullDemoEstimate | null;
  estimatedFromRounds: boolean;
  estimatedCapture: boolean;
  blockers: readonly FullDemoNotice[];
  warnings: readonly FullDemoNotice[];
  notices: ReactNode;
};

export function FullDemoSummary({
  title,
  meta,
  length,
  estimate,
  estimatedFromRounds,
  estimatedCapture,
  blockers,
  warnings,
  notices,
}: FullDemoSummaryProps): ReactNode {
  const shownWarnings = [...new Set(warnings.map(fullDemoWarningText).filter((text) => text !== ''))];
  return (
    <Surface level="z2" radius="card" aria-labelledby="full-demo-title" className="flex min-w-0 flex-col gap-2 p-4">
      <h1 id="full-demo-title" className="text-[20px] font-semibold tracking-[-0.02em] wrap-anywhere text-(--sp-ink-1)">
        {title}
      </h1>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-(--sp-ink-2)">
        <span>{meta}</span>
        <span className="text-[15px] font-semibold tabular-nums text-(--sp-ink-1)">{length ?? 'Duración por calcular'}</span>
      </p>
      {estimate ? (
        <details className="group/estimate text-xs text-(--sp-ink-2)">
          <summary
            className={cn(
              'flex min-h-7 cursor-pointer list-none items-center gap-1.5 rounded-[var(--sp-radius-control)] hover:text-(--sp-ink-1) [&::-webkit-details-marker]:hidden',
              DS_FOCUS_RING,
            )}
          >
            <ChevronRight aria-hidden className="size-3.5 transition-transform duration-150 group-open/estimate:rotate-90" />
            <span>Espacio necesario</span>
            <span className="font-medium tabular-nums text-(--sp-ink-1)">{formatBytes(estimate.needed_bytes)}</span>
          </summary>
          <div className="flex flex-col gap-1 pt-1 pl-5 leading-relaxed">
            <p>
              Procesamiento a 1×: <span className="tabular-nums text-(--sp-ink-1)">{approximateMinutes(estimate.processing_seconds_at_1x)}</span>
            </p>
            {estimate.camera_seconds > 0 ? <p>Incluye unos {estimate.camera_seconds} s de grabación adicional para la segunda cámara.</p> : null}
            <p>
              {estimate.capture_seconds ? 'Se presupone grabación y montaje en tiempo real.' : 'Solo montaje en tiempo real. Se reutilizan las capturas.'}
              {' '}El tiempo puede variar según el PC y la cola.
            </p>
            {estimatedCapture ? <p>Se estima una grabación nueva.{estimatedFromRounds ? ' La duración por rondas no incluye los clips añadidos.' : ''}</p> : null}
          </div>
        </details>
      ) : null}
      {notices}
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
    </Surface>
  );
}

export function FullDemoActionBar({
  help,
  error,
  back,
  cta,
}: {
  help: string | null;
  error: string | null;
  back: ProduceBack;
  cta: ReactNode;
}): ReactNode {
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
      {help ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {help}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ProduceBackButton back={back} />
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{cta}</div>
      </div>
    </div>
  );
}
