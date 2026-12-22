import { useId, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import type { Preset } from '@/lib/api/types';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { PresetPreview } from './preset-preview';

export type StylePicturesProps = {
  label: string;
  presets: readonly Preset[];
  selected: string | null;
  map: string;
  centered: boolean;
  disabled: boolean;
  onSelect: (name: string) => void;
};

export function StylePictures({ label, presets, selected, map, centered, disabled, onSelect }: StylePicturesProps): ReactNode {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <p id={id} className="text-[13px] font-medium text-(--sp-ink-1)">
        {label}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {presets.map((preset) => {
          const active = preset.name === selected;
          return (
            <button
              key={preset.name}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => {
                if (!active) onSelect(preset.name);
              }}
              className={cn(
                'relative flex min-w-0 cursor-pointer flex-col items-center gap-1.5 rounded-[var(--sp-radius-card)] border p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                active
                  ? 'border-(--sp-ink-1) bg-(--sp-surface-elevated)'
                  : 'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong)',
                DS_FOCUS_RING,
              )}
            >
              <PresetPreview preset={preset} map={map} centered={centered} className="w-full max-w-24" />
              <span className="w-full text-center text-xs leading-tight font-medium wrap-anywhere text-(--sp-ink-1)">
                {preset.label}
              </span>
              {active ? (
                <span
                  aria-hidden
                  className="absolute top-2.5 right-2.5 grid size-5 place-items-center rounded-full bg-(--sp-cta-bg) text-(--sp-cta-fg)"
                >
                  <Check className="size-3.5" />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
