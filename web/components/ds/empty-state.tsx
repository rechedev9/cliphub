import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Surface } from './surface';

export type EmptyStateProps = {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  className?: string;
};

export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  className,
}: EmptyStateProps): ReactElement {
  return (
    <Surface
      level="z2"
      data-slot="ds-empty-state"
      className={cn('flex flex-col items-center justify-center gap-3 px-6 py-10 text-center', className)}
    >
      {icon ? (
        <div
          aria-hidden
          className="grid size-11 place-items-center rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-2) [&_svg]:size-5"
        >
          {icon}
        </div>
      ) : null}
      <div className="max-w-md space-y-1">
        <p className="text-[15px] font-semibold text-(--sp-ink-1)">{title}</p>
        {description ? <p className="text-[13px] leading-relaxed text-(--sp-ink-2)">{description}</p> : null}
      </div>
      {action || secondaryAction ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </Surface>
  );
}
