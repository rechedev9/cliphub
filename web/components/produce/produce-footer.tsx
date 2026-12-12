'use client';

import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { PRODUCE_READY_HINT } from '@/lib/produce/copy';
import type { CreativeBriefItem } from '@/lib/reel-brief';
import { ProduceBackButton } from '@/components/produce/produce-back-button';
import type { ProduceBack } from '@/components/produce/use-produce-back';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

export type ProduceFooterTone = 'short' | 'full' | 'stream' | 'summary';

export type ProduceFooterProps = {
  tone?: ProduceFooterTone;
  eyebrow: string;
  summary: ReactNode | null;
  hint: string;
  onHintAction?: () => void;
  briefItems: ReadonlyArray<CreativeBriefItem>;
  briefNote?: ReactNode;
  readyHint?: ReactNode;
  ready: boolean;
  busy: boolean;
  back: ProduceBack;
  error: string | null;
  warning?: string | null;
  cta: ReactNode;
};

export function ProduceFooter({
  tone = 'short',
  eyebrow,
  summary,
  hint,
  onHintAction,
  briefItems,
  briefNote,
  readyHint = PRODUCE_READY_HINT,
  ready,
  busy,
  back,
  error,
  warning,
  cta,
}: ProduceFooterProps): ReactNode {
  const briefId = `produce-brief-${tone}`;
  const nextStep = ready ? readyHint : hint;
  const nextStepContent: ReactNode =
    !ready && onHintAction ? (
      <button
        type="button"
        onClick={onHintAction}
        className={cn(
          'rounded-[4px] text-left text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-(--sp-ink-1)',
          DS_FOCUS_RING,
        )}
      >
        {nextStep}
      </button>
    ) : (
      nextStep
    );

  return (
    <div data-slot="produce-actions" className="flex flex-col gap-2.5">
      {briefItems.length > 0 ? (
        <details className="group/brief">
          <summary
            id={briefId}
            className={cn(
              'flex min-h-7 cursor-pointer list-none items-center gap-1.5 rounded-[var(--sp-radius-control)] text-xs font-medium text-(--sp-ink-2) hover:text-(--sp-ink-1) [&::-webkit-details-marker]:hidden',
              DS_FOCUS_RING,
            )}
          >
            <ChevronRight
              aria-hidden
              className="size-3.5 transition-transform duration-150 group-open/brief:rotate-90"
            />
            Resumen de la configuración
          </summary>
          <Surface level="z3" radius="card" aria-labelledby={briefId} className="mt-2 max-h-[28dvh] overflow-y-auto p-3">
            <dl className="grid grid-cols-1 gap-y-1.5 text-xs">
              {briefItems.map((item) => (
                <div key={item.label} className="flex items-baseline justify-between gap-2">
                  <dt className="text-(--sp-ink-3)">{item.label}</dt>
                  <dd className="min-w-0 flex-1 text-right font-medium wrap-anywhere text-(--sp-ink-1)">{item.value}</dd>
                </div>
              ))}
            </dl>
            {briefNote ? <div className="mt-2 text-xs text-(--sp-ink-2)">{briefNote}</div> : null}
          </Surface>
        </details>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
        >
          {error}
        </p>
      ) : null}

      {warning ? <p role="status" className="text-xs text-(--sp-warning)">{warning}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-[1_1_11rem]">
          <p className="text-[11px] font-medium text-(--sp-ink-3)">{eyebrow}</p>
          {summary !== null ? (
            <p className="mt-0.5 text-xs wrap-anywhere text-(--sp-ink-1)">{summary}</p>
          ) : (
            <p className="mt-0.5 text-xs text-(--sp-ink-2)">{hint}</p>
          )}
          {!busy && (summary !== null || ready) && !(ready && warning) ? (
            <p role="status" className={ready ? 'sr-only' : 'mt-1 text-xs text-(--sp-ink-2)'}>
              {nextStepContent}
            </p>
          ) : null}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <ProduceBackButton back={back} />
          {cta}
        </div>
      </div>
    </div>
  );
}
