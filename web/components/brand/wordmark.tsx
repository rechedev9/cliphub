import { cn } from '@/lib/utils';
import { currentEdition } from '@/lib/edition-routes';
import { FRAGOR_VIEW_BOX, FragorPaths } from '@/components/brand/fragor-paths';
import { BRAND_NAME } from '@/lib/product-name';

export type WordmarkProps = {
  className?: string;
};

export function BrandMark({ className }: { className?: string }) {
  const web = currentEdition() === 'web';

  return (
    <svg
      aria-hidden
      viewBox={web ? '52 52 896 896' : FRAGOR_VIEW_BOX}
      className={cn('size-8 shrink-0', className)}
      fill="none"
    >
      {web ? (
        <>
          <path className="stroke-fg-1" strokeWidth="132" d="M685.8 667.3A250 250 0 1 1 685.8 332.7" />
          <path className="fill-brand-accent" d="M418 352 418 648 700 500Z" />
        </>
      ) : (
        <FragorPaths ink="fill-fg-1" accent="fill-brand-accent" />
      )}
    </svg>
  );
}

export function Wordmark({ className }: WordmarkProps) {
  const compact = currentEdition() !== 'web';

  return (
    <span className={cn('inline-flex items-center', compact ? 'gap-2' : 'gap-2.5', className)}>
      <BrandMark className={compact ? 'size-8' : 'size-9'} />
      <span className={cn('font-display text-title font-bold leading-none text-fg-1', compact ? 'tracking-normal whitespace-nowrap' : 'tracking-wider')}>
        {BRAND_NAME}
      </span>
    </span>
  );
}
