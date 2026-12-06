import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center gap-1.5 rounded-[var(--sp-radius-control)] border font-medium whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-2)',
        brand: 'border-(--sp-brand-pulse)/45 bg-(--sp-brand-pulse)/14 text-(--sp-ink-1)',
        success: 'border-(--sp-success)/40 bg-(--sp-success)/12 text-(--sp-success)',
        warning: 'border-(--sp-warning)/40 bg-(--sp-warning)/12 text-(--sp-warning)',
        danger: 'border-(--sp-danger)/40 bg-(--sp-danger)/12 text-(--sp-danger)',
      },
      size: {
        sm: 'h-5 px-2 text-xs',
        md: 'h-6 px-2.5 text-xs',
      },
    },
    defaultVariants: {
      tone: 'neutral',
      size: 'sm',
    },
  },
);

const DOT_CLASS: Record<NonNullable<VariantProps<typeof badgeVariants>['tone']>, string> = {
  neutral: 'bg-(--sp-ink-3)',
  brand: 'bg-(--sp-brand-pulse)',
  success: 'bg-(--sp-success)',
  warning: 'bg-(--sp-warning)',
  danger: 'bg-(--sp-danger)',
};

export type BadgeProps = ComponentPropsWithoutRef<'span'> &
  VariantProps<typeof badgeVariants> & {
    dot?: boolean;
    pulse?: boolean;
    mono?: boolean;
  };

export function Badge({
  tone = 'neutral',
  size = 'sm',
  dot = false,
  pulse = false,
  mono = false,
  className,
  children,
  ...props
}: BadgeProps): ReactElement {
  const safeTone = tone ?? 'neutral';
  return (
    <span
      data-slot="ds-badge"
      data-tone={safeTone}
      className={cn(badgeVariants({ tone: safeTone, size }), mono && 'font-mono tabular-nums', className)}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden
          className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASS[safeTone], pulse && 'live-pulse')}
        />
      ) : null}
      {children}
    </span>
  );
}
