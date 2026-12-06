import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type SectionHeaderProps = {
  title: string;
  titleId?: string;
  description?: ReactNode;
  count?: number | string;
  actions?: ReactNode;
  className?: string;
};

export function SectionHeader({
  title,
  titleId,
  description,
  count,
  actions,
  className,
}: SectionHeaderProps): ReactElement {
  return (
    <div
      data-slot="ds-section-header"
      className={cn('flex flex-wrap items-center justify-between gap-3', className)}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 id={titleId} className="text-[15px] leading-snug font-semibold text-(--sp-ink-1)">
            {title}
          </h2>
          {count !== undefined ? (
            <span className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) px-1.5 py-0.5 font-mono text-xs text-(--sp-ink-3) tabular-nums">
              {count}
            </span>
          ) : null}
        </div>
        {description ? <p className="mt-0.5 text-xs text-(--sp-ink-2)">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
