'use client';

import type { ReactNode } from 'react';

export function StreamStepPanel({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <aside className="flex min-w-0 flex-col gap-4 overflow-x-hidden">
      <h2 className="font-display text-sm font-semibold text-(--sp-ink-1)">{title}</h2>
      {children}
    </aside>
  );
}
