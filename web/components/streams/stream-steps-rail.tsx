'use client';

import type { ReactNode } from 'react';
import type { CreateStep } from '@/lib/produce/create-flow';
import { STREAM_WORKFLOW_STEPS, type StreamStep, type StreamStepEntry } from '@/lib/streams/editor';
import { StepList } from '@/components/produce/workspace-stepper';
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
    <div className="flex min-w-0 w-full flex-col gap-2">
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
            'text-[13px]',
            autosave === 'failed' ? 'text-(--sp-danger)' : 'text-(--sp-ink-3)',
          )}
        >
          {AUTOSAVE_LABEL[autosave]}
        </p>
      </div>

      <StepList
        interactive
        steps={[
          { label: STREAM_WORKFLOW_STEPS[0], state: 'done' },
          ...steps.map((step): CreateStep => {
            if (step.key === activeStep) return { label: step.label, state: 'current' };
            return { label: step.label, state: step.done ? 'done' : 'pending' };
          }),
        ]}
        targets={[null, ...steps.map((step) => ({
          onSelect: () => onSelectStep(step.key), disabled: step.disabled, detail: step.detail,
        }))]}
      />
    </div>
  );
}
