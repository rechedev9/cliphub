import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from './button';

export type SwitchProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  className?: string;
};

export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  className,
  ...aria
}: SwitchProps): ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      data-slot="ds-switch"
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 ease-out disabled:pointer-events-none disabled:opacity-45',
        checked
          ? 'border-white/35 bg-(--sp-cta-bg)'
          : 'border-(--sp-hairline-strong) bg-(--sp-surface-elevated)',
        DS_FOCUS_RING,
        className,
      )}
      {...aria}
    >
      <span
        aria-hidden
        className={cn(
          'block size-3.5 rounded-full transition-transform duration-150 ease-out',
          checked
            ? 'translate-x-[1.125rem] bg-(--sp-cta-fg)'
            : 'translate-x-[0.1875rem] bg-(--sp-ink-2)',
        )}
      />
    </button>
  );
}
