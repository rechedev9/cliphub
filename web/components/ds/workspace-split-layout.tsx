'use client';

import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Surface } from './surface';

export type WorkspaceSplitLayoutProps = {
  saveStatus?: ReactNode;
  stepKey?: string;
  stepper?: ReactNode;
  stage: ReactNode;
  inspector: ReactNode;
  inspectorFooter?: ReactNode;
  className?: string;
};

export function WorkspaceSplitLayout({
  saveStatus,
  stepKey,
  stepper,
  stage,
  inspector,
  inspectorFooter,
  className,
}: WorkspaceSplitLayoutProps): ReactElement {
  const hasSteps = Boolean(stepper);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (stepKey !== undefined) panel.current?.scrollTo({ top: 0 });
  }, [stepKey]);
  const steps = useRef<HTMLDivElement>(null);
  const layout = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const header = steps.current;
    const root = layout.current;
    if (!header || !root) return;
    const measure = () => root.style.setProperty('--steps-height', header.offsetHeight + 'px');
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--steps-height');
    };
  }, [hasSteps]);

  return (
    <div
      ref={layout}
      data-slot="ds-workspace-split"
      data-produce-workspace="true"
      className={cn('flex min-h-[calc(100dvh-4.5rem)] flex-col gap-4', className)}
    >
      {hasSteps ? (
        <div
          ref={steps}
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
          className="contents lg:sticky lg:top-14 lg:flex lg:max-h-[calc(100dvh-5.5rem-var(--steps-height,0px))] lg:min-h-0 lg:min-w-0 lg:flex-col lg:overflow-hidden"
        >
          <div ref={panel} className="min-h-0 min-w-0 flex-1 p-4 lg:[scrollbar-gutter:stable] max-lg:rounded-[var(--sp-radius-card)] max-lg:border max-lg:border-(--sp-hairline) max-lg:bg-(--sp-surface-card) lg:overflow-y-auto">{inspector}</div>
          {inspectorFooter ? (
            <div className="shrink-0 border-t border-(--sp-hairline) bg-(--sp-surface-card) px-4 py-3 max-lg:sticky max-lg:bottom-0 max-lg:z-20">
              {saveStatus ? <div role="status" className="mb-1.5 text-[13px] text-(--sp-ink-2)">{saveStatus}</div> : null}
              {inspectorFooter}
            </div>
          ) : null}
        </Surface>
      </div>
    </div>
  );
}
