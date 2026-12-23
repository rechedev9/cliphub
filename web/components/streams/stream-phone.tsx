import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StreamPhones({ children }: { children: ReactNode }): ReactNode {
  return <ul className="flex flex-wrap items-start justify-center gap-4">{children}</ul>;
}

export function StreamPhone({ landscape, screen, children }: { landscape: boolean; screen: ReactNode; children: ReactNode }): ReactNode {
  return (
    <li className={cn('flex min-w-0 flex-col gap-2', landscape ? 'w-[min(100%,28rem)]' : 'w-[clamp(11rem,20vw,15rem)]')}>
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
