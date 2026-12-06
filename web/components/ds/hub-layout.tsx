import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PageHeader } from './page-header';

export type HubLayoutProps = {
  title: string;
  description?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function HubLayout({
  title,
  description,
  meta,
  actions,
  toolbar,
  aside,
  children,
  className,
}: HubLayoutProps): ReactElement {
  return (
    <div data-slot="ds-hub-layout" className={cn('flex flex-col gap-5', className)}>
      <PageHeader title={title} description={description} meta={meta} actions={actions} />
      {toolbar ? (
        <div
          data-slot="ds-hub-toolbar"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-(--sp-hairline) pb-3"
        >
          {toolbar}
        </div>
      ) : null}
      {aside ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className="min-w-0">{children}</div>
          <aside className="min-w-0 lg:sticky lg:top-14">{aside}</aside>
        </div>
      ) : (
        <div className="min-w-0">{children}</div>
      )}
    </div>
  );
}
