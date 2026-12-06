import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from './button';

export type InputProps = ComponentPropsWithoutRef<'input'>;

export function Input({ className, type, ...props }: InputProps): ReactElement {
  return (
    <input
      type={type}
      data-slot="ds-input"
      className={cn(
        'h-8 w-full min-w-0 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-card) px-2.5 py-1 text-[13px] text-(--sp-ink-1)',
        'placeholder:text-(--sp-ink-3) transition-[border-color,background-color] duration-150 ease-out',
        'hover:border-white/25 focus-visible:border-white/45 focus-visible:bg-(--sp-surface-elevated)',
        'disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-(--sp-danger)',
        DS_FOCUS_RING,
        className,
      )}
      {...props}
    />
  );
}
