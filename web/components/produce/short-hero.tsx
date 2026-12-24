import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Surface } from '@/components/ds/surface';

export type ShortHeroProps = {
  title: string;
  count: string;
  duration: string;
  overNotice: string | null;
  notices?: ReactNode;
  children?: ReactNode;
};

export function ShortHero({ title, count, duration, overNotice, notices, children }: ShortHeroProps): ReactNode {
  return (
    <Surface level="z2" radius="card" aria-labelledby="short-hero-title" className="flex min-w-0 flex-col gap-4 px-4 py-4">
      <h1 id="short-hero-title" className="wrap-anywhere text-[20px] leading-tight font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
        {title}
      </h1>
      <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] font-semibold tabular-nums text-(--sp-ink-1)">
        <span>{count}</span>
        <span aria-hidden className="text-(--sp-ink-3)">·</span>
        <span className={cn(overNotice !== null && 'text-(--sp-warning)')}>{duration}</span>
      </p>
      {overNotice ? <p className="text-xs text-(--sp-warning)">{overNotice}</p> : null}
      {notices}
      {children}
    </Surface>
  );
}
