'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Check, ChevronLeft } from 'lucide-react';
import { createFlowSteps, type CreateFlow, type CreateStep } from '@/lib/produce/create-flow';
import { cn } from '@/lib/utils';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';

export type WorkspaceStepTarget =
  | { readonly href: string }
  | { readonly onSelect: () => void; readonly busy?: boolean; readonly disabled?: boolean; readonly detail?: string };

export type StepPicture = { readonly art: ReactNode; readonly label: string; readonly kind?: 'player' };

export type WorkspaceStepperProps = {
  flow: CreateFlow;
  step: number;
  pictures?: readonly (StepPicture | null)[];
  targets?: readonly (WorkspaceStepTarget | null)[];
  backHref?: string;
  backLabel?: string;
  onBack?: () => void;
  rightSlot?: ReactNode;
  className?: string;
};

export function WorkspaceStepper({
  flow,
  step,
  pictures,
  targets,
  backHref,
  backLabel,
  onBack,
  rightSlot,
  className,
}: WorkspaceStepperProps): ReactNode {
  const steps = createFlowSteps(flow, step);

  return (
    <div className={cn('flex w-full min-w-0 flex-wrap items-center justify-between gap-3', className)}>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {backHref ? (
          <Button asChild variant="ghost" size="sm" className="-ml-1.5 text-(--sp-ink-2)">
            <Link href={backHref}>
              <ChevronLeft aria-hidden />
              {backLabel ?? 'Volver'}
            </Link>
          </Button>
        ) : null}
        {!backHref && onBack ? (
          <Button type="button" variant="ghost" size="sm" onClick={onBack} className="-ml-1.5 text-(--sp-ink-2)">
            <ChevronLeft aria-hidden />
            {backLabel ?? 'Volver'}
          </Button>
        ) : null}

        <StepList steps={steps} targets={targets} pictures={pictures} />
      </div>

      {rightSlot ? <div className="flex shrink-0 flex-wrap items-center gap-2">{rightSlot}</div> : null}
    </div>
  );
}

export function StepList({ steps, targets, pictures, interactive }: {
  steps: readonly CreateStep[];
  targets?: WorkspaceStepperProps['targets'];
  pictures?: WorkspaceStepperProps['pictures'];
  interactive?: boolean;
}) {
  return (
    <nav aria-label="Pasos del flujo" className="min-w-0">
      <ol className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {steps.map((entry, index) => (
          <li
            key={entry.label}
            aria-current={entry.state === 'current' ? 'step' : undefined}
            className="flex items-center gap-1.5"
          >
            {index > 0 ? (
              <span aria-hidden className="h-px w-3 bg-(--sp-hairline-strong)" />
            ) : null}
            <StepPill
              entry={entry}
              index={index}
              picture={entry.state === 'done' ? (pictures?.[index] ?? null) : null}
              target={interactive || entry.state === 'done' ? (targets?.[index] ?? null) : null}
            />
          </li>
        ))}
      </ol>
    </nav>
  );
}

function StepPill({
  entry,
  index,
  picture,
  target,
}: {
  entry: CreateStep;
  index: number;
  picture: StepPicture | null;
  target: WorkspaceStepTarget | null;
}): ReactNode {
  const isCurrent = entry.state === 'current';
  const isDone = entry.state === 'done';

  const pillContent = picture ? (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className={cn(
          'h-7 shrink-0 overflow-hidden rounded-[4px] border border-(--sp-hairline-strong)',
          picture.kind === 'player' ? 'grid w-7 place-items-center' : 'w-12',
        )}
      >
        {picture.art}
      </span>
      <span className="max-w-48 truncate text-[13px] font-medium text-(--sp-ink-1)">
        <span className="sr-only">{entry.label}: </span>
        {picture.label}
        <span className="sr-only"> (hecho)</span>
      </span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className={cn(
          'grid size-4.5 shrink-0 place-items-center rounded-full text-[11px] font-mono tabular-nums',
          isCurrent && 'bg-(--sp-brand-pulse) text-(--sp-ink-1) font-semibold',
          isDone && 'bg-(--sp-success)/18 text-(--sp-success)',
          !isCurrent && !isDone && 'bg-(--sp-surface-elevated) text-(--sp-ink-3)',
        )}
      >
        {isDone ? <Check className="size-3" strokeWidth={2.5} /> : index + 1}
      </span>
      <span
        className={cn(
          'text-[13px] whitespace-nowrap',
          isCurrent && 'font-semibold text-(--sp-ink-1)',
          isDone && 'font-medium text-(--sp-ink-2)',
          !isCurrent && !isDone && 'font-normal text-(--sp-ink-3)',
        )}
      >
        {entry.label}
        {isDone ? <span className="sr-only"> (hecho)</span> : null}
      </span>
    </span>
  );

  const baseClass = cn(
    'inline-flex items-center rounded-[var(--sp-radius-control)] px-2 transition-colors duration-150',
    picture ? 'h-9 pl-1' : 'h-7',
    isCurrent && 'border border-(--sp-hairline-strong) bg-(--sp-surface-elevated)',
    target !== null && 'hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
    DS_FOCUS_RING,
  );

  if (target === null) {
    return <span className={baseClass}>{pillContent}</span>;
  }
  let title = `Volver al paso ${index + 1}: ${entry.label}`;
  if (picture) title = picture.kind === 'player' ? 'Cambiar de jugador' : 'Cambiar la partida';
  if ('href' in target) {
    return (
      <Link href={target.href} title={title} className={baseClass}>
        {pillContent}
      </Link>
    );
  }
  return (
    <button
      type="button"
      title={target.detail ?? title}
      disabled={target.busy === true || target.disabled}
      aria-current={isCurrent ? 'step' : undefined}
      aria-busy={target.busy === true}
      onClick={target.onSelect}
      className={cn(baseClass, 'disabled:pointer-events-none disabled:opacity-50')}
    >
      {pillContent}
    </button>
  );
}
