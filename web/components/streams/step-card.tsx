import type { ReactNode } from 'react';
import { Surface } from '@/components/ds/surface';
import { cn } from '@/lib/utils';

export function StreamStepCard({
  title,
  control,
  children,
  className,
}: {
  title: string;
  control?: ReactNode;
  children: ReactNode;
  className?: string;
}): ReactNode {
  return (
    <Surface asChild level="z1" rim className={cn('flex flex-col gap-2.5 p-3.5', className)}>
      <section aria-label={title}>
        <div className="flex min-h-5 items-center justify-between gap-3">
          <span className="text-xs font-medium text-(--sp-ink-2)">{title}</span>
          {control}
        </div>
        {children}
      </section>
    </Surface>
  );
}
