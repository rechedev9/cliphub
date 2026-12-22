import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Surface } from './surface';

export type CreationLayoutProps = {
  stepper?: ReactNode;
  banner?: ReactNode;
  stage?: ReactNode;
  stageShape?: 'portrait' | 'landscape';
  saveStatus?: ReactNode;
  actions?: ReactNode;
  wide?: boolean;
  children: ReactNode;
};

export function CreationLayout({
  stepper,
  banner,
  stage,
  stageShape = 'portrait',
  saveStatus,
  actions,
  wide = false,
  children,
}: CreationLayoutProps): ReactElement {
  return (
    <div
      data-slot="ds-creation-layout"
      data-produce-workspace="true"
      className="flex min-h-[calc(100dvh-4.5rem)] flex-col gap-4"
    >
      {stepper ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--sp-hairline) pb-3">{stepper}</div>
      ) : null}
      {banner}
      <div
        className={cn(
          'mx-auto grid w-full flex-1 grid-cols-1 items-start gap-6',
          !stage && (wide ? 'max-w-7xl' : 'max-w-2xl'),
          stage && stageShape === 'portrait' && 'max-w-5xl md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
          stage && stageShape === 'landscape' && 'max-w-7xl md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
        )}
      >
        {stage ? <section data-slot="ds-creation-stage" className="min-w-0 max-md:order-2 md:sticky md:top-14">{stage}</section> : null}
        <div className="flex min-w-0 flex-col gap-4">
          {children}
          {actions ? (
            <Surface level="z2" radius="card" data-slot="ds-creation-actions" className="sticky bottom-3 z-20 px-4 py-3">
              {saveStatus ? <div role="status" className="mb-1.5 text-[13px] text-(--sp-ink-2)">{saveStatus}</div> : null}
              {actions}
            </Surface>
          ) : null}
        </div>
      </div>
    </div>
  );
}
