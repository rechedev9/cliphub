import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from './button';

export type SegmentedOption<T extends string> = {
  value: T;
  label: ReactNode;
  disabled?: boolean;
};

export type SegmentedControlProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  'aria-label': string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
};

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  'aria-label': ariaLabel,
  size = 'md',
  fullWidth = false,
  className,
}: SegmentedControlProps<T>): ReactElement {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      data-slot="ds-segmented"
      className={cn(
        'items-center gap-0.5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) p-0.5',
        fullWidth ? 'flex w-full' : 'inline-flex',
        className,
      )}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={option.disabled}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-[calc(var(--sp-radius-control)-2px)] font-medium whitespace-nowrap transition-colors duration-150',
              fullWidth && 'flex-1',
              size === 'sm' ? 'h-6 px-2.5 text-xs' : 'h-7 px-3 text-[13px]',
              selected
                ? 'bg-(--sp-surface-elevated) text-(--sp-ink-1) shadow-(--sp-rim-light-subtle)'
                : 'text-(--sp-ink-2) hover:text-(--sp-ink-1)',
              'disabled:pointer-events-none disabled:opacity-45',
              DS_FOCUS_RING,
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
