'use client';

import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { STREAM_WORKFLOW_STEPS, type StreamStep, type StreamStepEntry } from '@/lib/streams/editor';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { cn } from '@/lib/utils';

export type StreamAutosaveState = 'saving' | 'saved' | 'failed';

const AUTOSAVE_LABEL: Record<StreamAutosaveState, string> = {
  saving: 'Guardando borrador...',
  saved: 'Borrador guardado en este PC',
  failed: 'Borrador local · guardado pendiente',
};

export function StreamStepsRail({
  steps,
  activeStep,
  sourceTitle,
  sourceMeta,
  autosave,
  onSelectStep,
}: {
  steps: StreamStepEntry[];
  activeStep: StreamStep;
  sourceTitle: string;
  sourceMeta: string;
  autosave: StreamAutosaveState;
  onSelectStep: (step: StreamStep) => void;
}): ReactNode {
  return (
    <nav aria-label="Pasos" className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="truncate font-display text-sm font-semibold text-(--sp-ink-1)" title={sourceTitle}>
            {sourceTitle}
          </h1>
          <span className="truncate text-xs text-(--sp-ink-3)">{sourceMeta}</span>
        </div>
        <p
          role="status"
          className={cn(
            'text-[11px]',
            autosave === 'failed' ? 'text-(--sp-danger)' : 'text-(--sp-ink-3)',
          )}
        >
          {AUTOSAVE_LABEL[autosave]}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex h-7 items-center gap-1.5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) px-2.5 text-xs text-(--sp-ink-2)">
          <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-(--sp-success)/15 text-(--sp-success)">
            <Check aria-hidden className="size-2.5" />
          </span>
          <span>{STREAM_WORKFLOW_STEPS[0]}</span>
          <span className="sr-only"> (hecho)</span>
        </div>

        {steps.map((step) => {
          const active = step.key === activeStep;
          return (
            <button
              key={step.key}
              type="button"
              aria-current={active ? 'step' : undefined}
              disabled={step.disabled}
              title={step.disabled ? step.detail : undefined}
              onClick={() => onSelectStep(step.key)}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-[var(--sp-radius-control)] border px-2.5 text-xs whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-45',
                DS_FOCUS_RING,
                active
                  ? 'border-white/35 bg-(--sp-surface-elevated) font-semibold text-(--sp-ink-1) shadow-(--sp-rim-light-subtle)'
                  : 'border-(--sp-hairline) bg-(--sp-surface-card) text-(--sp-ink-2) enabled:hover:border-(--sp-hairline-strong) enabled:hover:text-(--sp-ink-1)',
              )}
            >
              <span
                className={cn(
                  'grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-semibold tabular-nums',
                  active && 'bg-(--sp-cta-bg) text-(--sp-cta-fg)',
                  !active && (step.done ? 'bg-(--sp-success)/15 text-(--sp-success)' : 'bg-(--sp-surface-elevated) text-(--sp-ink-3)'),
                )}
              >
                {step.done && !active ? <Check aria-hidden className="size-2.5" /> : step.number}
              </span>
              {step.label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
