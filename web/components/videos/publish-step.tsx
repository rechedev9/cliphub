'use client';

import type { ReactElement, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export type PublishStepProps = {
  index: number;
  done: boolean;
  title: string;
  detail: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
};

export function PublishStep({ index, done, title, detail, action, children }: PublishStepProps): ReactElement {
  return (
    <li className="flex gap-3.5 border-t border-(--sp-hairline) p-4 first:border-t-0">
      <span
        aria-hidden
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-[var(--sp-radius-control)] border font-mono text-xs font-semibold tabular-nums',
          'transition-[background-color,border-color,color] duration-150 ease-out',
          done
            ? 'border-(--sp-success)/50 bg-(--sp-success)/14 text-(--sp-success)'
            : 'border-(--sp-hairline-strong) bg-(--sp-surface-shell) text-(--sp-ink-2)',
        )}
      >
        {done ? <Check className="size-4" /> : index}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
            <h2 className="text-[15px] font-semibold text-(--sp-ink-1)">
              {title}
              {done ? <span className="sr-only"> (hecho)</span> : null}
            </h2>
            <p className="text-[13px] text-(--sp-ink-2)">{detail}</p>
          </div>
          {action}
        </div>
        {children}
      </div>
    </li>
  );
}
