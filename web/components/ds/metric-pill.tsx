import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type MetricPillTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const TONE_ACCENT: Record<MetricPillTone, string> = {
  neutral: 'text-(--sp-ink-1)',
  brand: 'text-(--sp-brand-pulse)',
  success: 'text-(--sp-success)',
  warning: 'text-(--sp-warning)',
  danger: 'text-(--sp-danger)',
};

export type MetricPillProps = {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  tone?: MetricPillTone;
  mono?: boolean;
  className?: string;
};

export function MetricPill({
  label,
  value,
  icon,
  tone = 'neutral',
  mono = false,
  className,
}: MetricPillProps): ReactElement {
  return (
    <div
      data-slot="ds-metric-pill"
      className={cn(
        'inline-flex items-center gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) px-2.5 py-1.5 shadow-(--sp-rim-light-subtle)',
        className,
      )}
    >
      {icon ? <span aria-hidden className="shrink-0 text-(--sp-ink-3) [&_svg]:size-3.5">{icon}</span> : null}
      <span className="text-xs text-(--sp-ink-3)">{label}</span>
      <span
        className={cn(
          'text-xs font-semibold tabular-nums',
          mono && 'font-mono',
          TONE_ACCENT[tone],
        )}
      >
        {value}
      </span>
    </div>
  );
}
