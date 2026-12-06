import type { ComponentPropsWithoutRef, ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from './button';

export type SliderProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'>;

export function Slider({ className, ...props }: SliderProps): ReactElement {
  return (
    <input
      type="range"
      data-slot="ds-slider"
      className={cn(
        'h-1.5 w-full cursor-pointer appearance-none rounded-full bg-(--sp-surface-elevated) accent-(--sp-cta-bg) disabled:cursor-not-allowed disabled:opacity-45',
        DS_FOCUS_RING,
        className,
      )}
      {...props}
    />
  );
}
