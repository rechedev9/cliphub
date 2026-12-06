'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, Compass } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import {
  defaultPublishTipPlatform,
  selectPublishTips,
  type PublishTipFormat,
  type PublishTipItem,
  type PublishTipPlatform,
} from '@/components/videos/publish-tips';

const CATEGORY_LABEL: Record<PublishTipItem['category'], string> = {
  hook: 'Gancho',
  retention: 'Retención',
  titles: 'Título',
  hashtags: 'Etiquetas',
  timing: 'Momento',
  avoid: 'Evitar',
  metrics: 'Métricas',
};

const CATEGORY_TONE: Record<PublishTipItem['category'], 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  hook: 'brand',
  retention: 'success',
  titles: 'neutral',
  hashtags: 'neutral',
  timing: 'success',
  avoid: 'warning',
  metrics: 'neutral',
};

export function PublishGuidancePanel({ format }: { format: PublishTipFormat }): ReactNode {
  const [open, setOpen] = useState(true);
  const [platform, setPlatform] = useState<PublishTipPlatform>(() => defaultPublishTipPlatform(format));
  const { active, tabs } = selectPublishTips({ format, platform });

  return (
    <Surface level="z2" className="flex flex-col overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className={cn(
          'flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-(--sp-surface-elevated)',
          DS_FOCUS_RING,
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Compass aria-hidden className="size-4 shrink-0 text-(--sp-ink-2)" />
          <span className="truncate text-[14px] font-semibold text-(--sp-ink-1)">
            Guía contextual de publicación
          </span>
        </div>
        <ChevronDown
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-(--sp-ink-3) transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>

      {open ? (
        <div className="flex flex-col gap-3 border-t border-(--sp-hairline) px-4 py-3.5">
          <div role="tablist" aria-label="Plataforma o enfoque" className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => {
              const selected = tab.platform === active.platform;
              return (
                <button
                  key={tab.platform}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setPlatform(tab.platform)}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-[var(--sp-radius-control)] border px-2.5 text-xs font-medium transition-colors',
                    DS_FOCUS_RING,
                    selected
                      ? 'border-transparent bg-(--sp-cta-bg) text-(--sp-cta-fg)'
                      : 'border-(--sp-hairline) bg-(--sp-surface-shell) text-(--sp-ink-2) hover:border-(--sp-hairline-strong) hover:text-(--sp-ink-1)',
                  )}
                >
                  <span>{tab.title}</span>
                  {tab.recommendedForFormat && !selected ? (
                    <span aria-hidden className="size-1.5 rounded-full bg-(--sp-brand-pulse)" />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-(--sp-ink-2)">{active.summary}</p>
            {active.recommendedForFormat ? (
              <Badge tone="brand" size="sm">Recomendado</Badge>
            ) : null}
          </div>

          <ul className="flex flex-col gap-2">
            {active.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-(--sp-ink-1)">{item.label}</span>
                  <Badge tone={CATEGORY_TONE[item.category]} size="sm">
                    {CATEGORY_LABEL[item.category]}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-(--sp-ink-2)">{item.text}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Surface>
  );
}
