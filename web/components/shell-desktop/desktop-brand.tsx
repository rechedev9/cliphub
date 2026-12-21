import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { FRAGOR_VIEW_BOX, FragorPaths } from '@/components/brand/fragor-paths';
import { PRODUCT_NAME } from '@/lib/product-name';

export function DesktopBrandMark({ className }: { className?: string }): ReactElement {
  return (
    <svg
      aria-hidden
      viewBox={FRAGOR_VIEW_BOX}
      className={cn('size-6 shrink-0', className)}
    >
      <FragorPaths ink="fill-(--sp-ink-1)" accent="fill-(--sp-brand-pulse)" />
    </svg>
  );
}

export function DesktopWordmark({ className }: { className?: string }): ReactElement {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <DesktopBrandMark className="size-6" />
      <span className="truncate text-[14px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
        {PRODUCT_NAME}
      </span>
    </span>
  );
}
