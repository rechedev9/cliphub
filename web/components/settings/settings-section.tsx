import type { ReactNode } from 'react';
import { currentEdition } from '@/lib/edition-routes';

export type SettingsSectionProps = {
  id: string;
  title: string;
  description?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
};

export function SettingsSection({ id, title, description, status, children }: SettingsSectionProps): ReactNode {
  const titleId = `${id}-title`;
  if (currentEdition() === 'desktop') {
    return (
      <section id={id} aria-labelledby={titleId} className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--sp-hairline) pb-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 id={titleId} className="text-[16px] font-semibold text-(--sp-ink-1)">
              {title}
            </h2>
            {description ? <div className="max-w-2xl text-[13px] leading-relaxed text-(--sp-ink-2)">{description}</div> : null}
          </div>
          {status ? <div className="shrink-0">{status}</div> : null}
        </div>
        <div className="flex max-w-2xl min-w-0 flex-col gap-4">{children}</div>
      </section>
    );
  }

  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="grid scroll-mt-20 gap-4 border-t border-border pt-7 @[56rem]/content:grid-cols-[17rem_minmax(0,1fr)] @[56rem]/content:gap-12"
    >
      <div className="flex flex-col items-start gap-1.5">
        <h2 id={titleId} className="text-body-lg font-semibold text-fg-1">
          {title}
        </h2>
        {description ? <div className="text-body-sm text-fg-2">{description}</div> : null}
        {status ? <div className="mt-1.5">{status}</div> : null}
      </div>
      <div className="flex max-w-2xl min-w-0 flex-col gap-4">{children}</div>
    </section>
  );
}
