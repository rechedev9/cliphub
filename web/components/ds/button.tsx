import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

export const DS_FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60';

export const dsButtonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--sp-radius-control)] border border-transparent text-[13px] font-medium whitespace-nowrap',
    'transition-[background-color,border-color,color,opacity] duration-150 ease-out',
    'disabled:pointer-events-none disabled:opacity-45',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    DS_FOCUS_RING,
  ],
  {
    variants: {
      variant: {
        primary:
          'bg-(--sp-cta-bg) text-(--sp-cta-fg) shadow-(--sp-rim-light) hover:bg-(--sp-cta-bg)/90',
        secondary:
          'border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-1) shadow-(--sp-rim-light-subtle) hover:border-white/25 hover:bg-white/10',
        ghost:
          'bg-transparent text-(--sp-ink-2) hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
        destructive:
          'border-(--sp-danger)/40 bg-(--sp-danger)/12 text-(--sp-danger) hover:border-(--sp-danger)/60 hover:bg-(--sp-danger)/20',
      },
      size: {
        sm: 'min-h-7 gap-1.5 px-2.5 text-[13px]',
        md: 'h-8 px-3.5 text-[13px]',
        lg: 'h-9 px-4 text-sm',
        icon: 'size-8',
        'icon-sm': 'size-7',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export type ButtonProps = ComponentPropsWithoutRef<'button'> &
  VariantProps<typeof dsButtonVariants> & {
    asChild?: boolean;
    loading?: boolean;
    loadingText?: string;
  };

export function Button({
  variant = 'primary',
  size = 'md',
  asChild = false,
  loading = false,
  loadingText,
  disabled,
  className,
  children,
  ...props
}: ButtonProps): ReactElement {
  const Comp = asChild ? Slot.Root : 'button';
  const busy = loading && !asChild;

  return (
    <Comp
      data-slot="ds-button"
      data-variant={variant}
      data-size={size}
      data-loading={busy ? 'true' : undefined}
      aria-busy={busy ? true : undefined}
      disabled={asChild ? disabled : disabled === true || busy}
      className={cn(dsButtonVariants({ variant, size }), className)}
      {...props}
    >
      {busy ? (
        <>
          <Loader2 aria-hidden className="animate-spin" />
          {loadingText !== undefined ? loadingText : children}
        </>
      ) : (
        children
      )}
    </Comp>
  );
}
