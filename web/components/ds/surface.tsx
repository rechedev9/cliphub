import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

export type SurfaceLevel = 'z0' | 'z1' | 'z2' | 'z3';
export type SurfaceRadius = 'control' | 'card' | 'modal';

const LEVEL_CLASS: Record<SurfaceLevel, string> = {
  z0: 'bg-(--sp-canvas)',
  z1: 'bg-(--sp-surface-shell) border border-(--sp-hairline)',
  z2: 'bg-(--sp-surface-card) border border-(--sp-hairline)',
  z3: 'bg-(--sp-surface-elevated) border border-(--sp-hairline-strong)',
};

const RIM_CLASS: Record<SurfaceLevel, string> = {
  z0: '',
  z1: '',
  z2: 'shadow-(--sp-rim-light-subtle)',
  z3: 'shadow-(--sp-rim-light)',
};

const RADIUS_CLASS: Record<SurfaceRadius, string> = {
  control: 'rounded-[var(--sp-radius-control)]',
  card: 'rounded-[var(--sp-radius-card)]',
  modal: 'rounded-[var(--sp-radius-modal)]',
};

export type SurfaceProps = ComponentPropsWithoutRef<'div'> & {
  level?: SurfaceLevel;
  rim?: boolean;
  interactive?: boolean;
  radius?: SurfaceRadius;
  asChild?: boolean;
};

export function Surface({
  level = 'z2',
  rim = level === 'z2' || level === 'z3',
  interactive = false,
  radius = 'card',
  asChild = false,
  className,
  ...props
}: SurfaceProps): ReactElement {
  const Comp = asChild ? Slot.Root : 'div';
  return (
    <Comp
      data-slot="ds-surface"
      data-level={level}
      className={cn(
        LEVEL_CLASS[level],
        rim && RIM_CLASS[level],
        RADIUS_CLASS[radius],
        interactive &&
          'transition-[background-color,border-color,box-shadow] duration-150 ease-out hover:border-(--sp-hairline-strong) hover:bg-(--sp-surface-elevated)',
        className,
      )}
      {...props}
    />
  );
}
