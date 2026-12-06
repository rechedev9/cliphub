import type { ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { PRODUCT_NAME } from '@/lib/product-name';

export function DesktopBrandMark({ className }: { className?: string }): ReactElement {
  return (
    <svg
      aria-hidden
      viewBox="52 52 896 896"
      className={cn('size-6 shrink-0', className)}
      fill="none"
    >
      <path className="stroke-(--sp-ink-1)" strokeWidth="132" d="M685.8 667.3A250 250 0 1 1 685.8 332.7" />
      <path className="fill-(--sp-brand-pulse)" d="M418 352 418 648 700 500Z" />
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
