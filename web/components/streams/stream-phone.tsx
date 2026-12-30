import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StreamPhones({ children, compact = false }: { children: ReactNode; compact?: boolean }): ReactNode {
  return <ul className={cn('flex flex-wrap items-start justify-center', compact ? 'gap-2' : 'gap-4')}>{children}</ul>;
}

function phoneWidth(landscape: boolean, compact: boolean): string {
  if (compact) return landscape ? 'w-[min(100%,12rem)]' : 'w-[clamp(4.5rem,8vw,6.5rem)]';
  return landscape ? 'w-[min(100%,28rem)]' : 'w-[clamp(11rem,20vw,15rem)]';
}

export function StreamPhone({
  landscape,
  screen,
  children,
  compact = false,
}: {
  landscape: boolean;
  screen: ReactNode;
  children: ReactNode;
  compact?: boolean;
}): ReactNode {
  const width = phoneWidth(landscape, compact);
  return (
    <li className={cn('flex min-w-0 flex-col gap-2', width)}>
      <div
        className={cn(
          'relative grid w-full place-items-center overflow-hidden rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-black',
          landscape ? 'aspect-video' : 'aspect-[9/16]',
        )}
      >
        {screen}
      </div>
      {children}
    </li>
  );
}
