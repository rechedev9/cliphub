'use client';

import type { ReactNode } from 'react';
import { STREAM_VARIANTS, type StreamVariant } from '@/lib/api/streams';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { LayoutGlyph } from '@/components/streams/layout-glyph';
import { cn } from '@/lib/utils';

export function StreamLayoutBar({
  variant,
  disabled,
  onVariantChange,
  faceOnly = false,
}: {
  faceOnly?: boolean;
  variant: StreamVariant;
  disabled: boolean;
  onVariantChange: (variant: StreamVariant) => void;
}): ReactNode {
  return (
    <div role="group" aria-label={faceOnly ? 'Tamaño de la cámara' : 'Aspecto del Short'} className="flex flex-col gap-2">
      {STREAM_VARIANTS.filter((entry) => !faceOnly || entry.needsFaceCrop).map((entry) => {
        const active = entry.value === variant;
        return (
          <button
            key={entry.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onVariantChange(entry.value)}
            className={cn(
              'flex items-center gap-3 rounded-[var(--sp-radius-control)] border px-3 py-2 text-left transition-colors duration-150 disabled:opacity-45',
              DS_FOCUS_RING,
              active
                ? 'border-white/35 bg-(--sp-surface-elevated) shadow-(--sp-rim-light)'
                : 'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong) hover:bg-(--sp-surface-elevated)/60',
            )}
          >
            <LayoutGlyph variant={entry.value} selected={active} />
            <span>
              <span className="block text-sm font-semibold text-(--sp-ink-1)">{entry.label}</span>
              <span className="block text-xs text-(--sp-ink-3)">{entry.subtitle}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
