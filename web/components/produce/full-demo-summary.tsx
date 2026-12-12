'use client';

import { useId, useState, type ReactNode } from 'react';
import type { CreativeBriefItem } from '@/lib/reel-brief';
import type { FullDemoEstimate } from '@/lib/full-demo-plan';
import { approximateMinutes, formatVideoDuration } from '@/lib/produce/full-demo-order';
import { formatBytes } from '@/lib/storage';
import { fullDemoBlockerText, fullDemoWarningText, type FullDemoNotice } from '@/lib/produce/full-demo-notices';
import { ProduceBackButton } from '@/components/produce/produce-back-button';
import type { ProduceBack } from '@/components/produce/use-produce-back';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

type ActionProps = {
  planState: string | null;
  status: string;
  error: string | null;
  back: ProduceBack;
  cta: ReactNode;
};

export type FullDemoSummaryProps = {
  durationSeconds: number | null;
  estimate: FullDemoEstimate | null;
  estimatedFromRounds: boolean;
  estimatedCapture: boolean;
  roundCount: number;
  briefItems: readonly CreativeBriefItem[];
  blockers: readonly FullDemoNotice[];
  warnings: readonly FullDemoNotice[];
  assetBusy: boolean;
};

export function FullDemoSummary({
  durationSeconds,
  estimate,
  estimatedFromRounds,
  estimatedCapture,
  roundCount,
  briefItems,
  blockers,
  warnings,
  assetBusy,
}: FullDemoSummaryProps): ReactNode {
  const headingId = useId();
  const [expanded, setExpanded] = useState(false);
  const active = briefItems.filter((item) => item.value !== 'No' && item.value !== 'Ninguno' && item.value !== 'Desactivados');
  const shownWarnings = [...new Set(warnings.map(fullDemoWarningText).filter((text) => text !== ''))];
  const durationLabel = estimatedFromRounds ? approximateMinutes : formatVideoDuration;

  return (
    <aside aria-labelledby={headingId} className="flex min-w-0 flex-col gap-4">
      <Surface level="z3" radius="card" className="grid gap-2 px-4 py-3 text-xs text-(--sp-ink-2)">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-(--sp-ink-1)">Estimación inicial</h2>
          <span>{roundCount > 0 ? `${roundCount} ${roundCount === 1 ? 'ronda' : 'rondas'}` : 'Todas las rondas'}</span>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 tabular-nums">
          <dt>Duración del vídeo</dt>
          <dd className="text-right font-semibold text-(--sp-ink-1)">
            {durationSeconds ? durationLabel(durationSeconds) : 'Por calcular'}
          </dd>
          {estimate ? (
            <>
              <dt>Procesamiento a 1×</dt>
              <dd className="text-right font-medium text-(--sp-ink-1)">{approximateMinutes(estimate.processing_seconds_at_1x)}</dd>
              <dt>Espacio necesario</dt>
              <dd className="text-right font-medium text-(--sp-ink-1)">{formatBytes(estimate.needed_bytes)}</dd>
            </>
          ) : null}
        </dl>
        {estimate ? (
          <details className="space-y-1 leading-relaxed">
            <summary className="cursor-pointer">Cómo se calcula</summary>
            {estimate.camera_seconds > 0 ? <p>Incluye unos {estimate.camera_seconds} s de grabación adicional para la segunda cámara.</p> : null}
            <p>
              {estimate.capture_seconds ? 'Se presupone grabación y montaje en tiempo real.' : 'Solo montaje en tiempo real. Se reutilizan las capturas.'}
              {' '}El tiempo puede variar según el PC y la cola.
            </p>
            {estimatedCapture ? <p>Se estima una grabación nueva.{estimatedFromRounds ? ' La duración por rondas no incluye los clips añadidos.' : ''}</p> : null}
          </details>
        ) : null}
      </Surface>

      <div className="flex flex-col gap-2.5">
        <h2 id={headingId} className="text-[13px] font-semibold text-(--sp-ink-1)">
          Lo que se va a grabar
        </h2>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs">
          {(expanded ? briefItems : active).map((item) => (
            <div key={item.label} className="contents">
              <dt className="text-(--sp-ink-3)">{item.label}</dt>
              <dd className="min-w-0 font-medium break-words text-(--sp-ink-1)">{item.value}</dd>
            </div>
          ))}
        </dl>
        {active.length < briefItems.length ? (
          <Button size="sm" variant="ghost" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Solo opciones activas' : 'Ver configuración completa'}
          </Button>
        ) : null}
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
