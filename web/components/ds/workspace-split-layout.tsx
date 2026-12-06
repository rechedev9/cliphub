import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Surface } from './surface';

export type WorkspaceSplitLayoutProps = {
  stepper?: ReactNode;
  stage: ReactNode;
  inspector: ReactNode;
  inspectorFooter?: ReactNode;
  className?: string;
};

export function WorkspaceSplitLayout({
  stepper,
  stage,
  inspector,
  inspectorFooter,
  className,
}: WorkspaceSplitLayoutProps): ReactElement {
  return (
    <div
      data-slot="ds-workspace-split"
      data-produce-workspace="true"
      className={cn('flex min-h-[calc(100dvh-5.5rem)] flex-col gap-4', className)}
    >
      {stepper ? (
        <div
          data-slot="ds-workspace-stepper"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-(--sp-hairline) pb-3"
        >
          {stepper}
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_370px] xl:grid-cols-[minmax(0,1fr)_410px]">
        <section data-slot="ds-workspace-stage" className="min-w-0">
          {stage}
        </section>

        <Surface
          level="z2"
          radius="card"
          data-slot="ds-workspace-inspector"
          className="flex min-h-0 min-w-0 flex-col overflow-hidden lg:sticky lg:top-14 lg:max-h-[calc(100dvh-5.5rem)]"
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{inspector}</div>
          {inspectorFooter ? (
            <div className="shrink-0 border-t border-(--sp-hairline) bg-(--sp-surface-card) px-4 py-3">
              {inspectorFooter}
            </div>
          ) : null}
        </Surface>
      </div>
    </div>
  );
}
