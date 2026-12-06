import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';

export type ProgressBarTone = 'brand' | 'neutral' | 'success' | 'warning' | 'danger';

const FILL_CLASS: Record<ProgressBarTone, string> = {
  brand: 'bg-(--sp-brand-pulse)',
  neutral: 'bg-(--sp-cta-bg)',
  success: 'bg-(--sp-success)',
  warning: 'bg-(--sp-warning)',
  danger: 'bg-(--sp-danger)',
};

export type ProgressBarProps = {
  value?: number | null;
  indeterminate?: boolean;
  tone?: ProgressBarTone;
  size?: 'xs' | 'sm';
  label?: string;
  className?: string;
};

export function ProgressBar({
  value = 0,
  indeterminate = false,
  tone = 'brand',
  size = 'sm',
  label,
  className,
}: ProgressBarProps): ReactElement {
  const clamped = value === null ? 0 : Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : clamped}
      data-slot="ds-progress"
      className={cn(
        'relative w-full overflow-hidden rounded-full bg-(--sp-surface-elevated)',
        size === 'xs' ? 'h-1' : 'h-1.5',
        className,
      )}
    >
      <span
        className={cn(
          'block h-full rounded-full transition-[width] duration-200 ease-linear',
          FILL_CLASS[tone],
          indeterminate && 'studio-indeterminate w-1/3',
        )}
        style={indeterminate ? undefined : { width: `${clamped}%` }}
      />
    </div>
  );
}
