'use client';

import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PageHeader } from './page-header';
import { Surface } from './surface';

export type SettingsNavItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
};

export type SettingsLayoutProps = {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  nav: readonly SettingsNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  children: ReactNode;
  className?: string;
};

export function SettingsLayout({
  title,
  description,
  actions,
  nav,
  activeId,
  onSelect,
  children,
  className,
}: SettingsLayoutProps): ReactElement {
  return (
    <div data-slot="ds-settings-layout" className={cn('flex flex-col gap-5', className)}>
      <PageHeader title={title} description={description} actions={actions} />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:items-start">
        <nav aria-label={title} className="flex flex-row gap-1 overflow-x-auto md:sticky md:top-14 md:flex-col">
          {nav.map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelect(item.id)}
                className={cn(
                  'flex min-h-9 shrink-0 items-center justify-between gap-2 rounded-[var(--sp-radius-control)] px-3 py-2 text-left text-[13px] font-medium transition-colors duration-150',
                  active
                    ? 'bg-(--sp-surface-elevated) text-(--sp-ink-1) shadow-(--sp-rim-light-subtle)'
                    : 'text-(--sp-ink-2) hover:bg-(--sp-surface-card) hover:text-(--sp-ink-1)',
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {item.icon ? (
                    <span aria-hidden className="shrink-0 text-(--sp-ink-3) [&_svg]:size-4">
                      {item.icon}
                    </span>
                  ) : null}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge}
              </button>
            );
          })}
        </nav>

        <Surface level="z2" radius="card" className="min-w-0 p-5">
          {children}
        </Surface>
      </div>
    </div>
  );
}
