import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from './button';

export type SelectProps = ComponentPropsWithoutRef<'select'>;

export function Select({ className, children, ...props }: SelectProps): ReactElement {
  return (
    <div className="relative inline-flex w-full min-w-0 items-center">
      <select
        data-slot="ds-select"
        className={cn(
          'h-8 w-full min-w-0 appearance-none rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) pr-8 pl-2.5 text-[13px] text-(--sp-ink-1)',
          'transition-[border-color,background-color] duration-150 ease-out',
          'hover:border-white/25 focus-visible:border-white/45 focus-visible:bg-(--sp-surface-elevated)',
          'disabled:pointer-events-none disabled:opacity-45',
          DS_FOCUS_RING,
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-2.5 size-3.5 text-(--sp-ink-3)"
      />
    </div>
  );
}
