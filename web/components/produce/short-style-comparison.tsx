import { useState, type ReactNode } from 'react';
import type { Preset } from '@/lib/api/types';
import { Badge } from '@/components/ds/badge';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ds/dialog';
import { cn } from '@/lib/utils';
import { presetDescription } from '@/lib/preset-copy';
import { PresetPreview } from './preset-preview';

type Props = {
  presets: readonly Preset[];
  map: string;
  centered: boolean;
  selected: string | null;
  busy: boolean;
  onSelect: (name: string) => void;
};

export function ShortStyleComparison({ presets, selected, busy, onSelect, map, centered }: Props): ReactNode {
  const [large, setLarge] = useState(false);
  return (
    <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>Compara los estilos</DialogTitle>
        <DialogDescription>
          Ejemplo sobre el mismo mapa. La partida real se verá al grabar. {centered ? 'Kill feed centrada activada.' : ''}
        </DialogDescription>
      </DialogHeader>
      <button type="button" className={cn('w-fit rounded-md border border-(--sp-hairline-strong) px-3 py-1 text-[13px]', DS_FOCUS_RING)}
        aria-pressed={large} onClick={() => setLarge(!large)}>{large ? 'Reducir ejemplos' : 'Ampliar ejemplos'}</button>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3">
        {presets.map((preset) => (
          <button
            key={preset.name}
            type="button"
            disabled={busy}
            aria-pressed={selected === preset.name}
            onClick={() => onSelect(preset.name)}
            className={cn(
              'flex flex-col items-start gap-2 rounded-[var(--sp-radius-card)] border p-3 text-left transition-colors disabled:opacity-50',
              selected === preset.name
                ? 'border-(--sp-brand-pulse)/70 bg-(--sp-surface-card)'
                : 'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong)',
              DS_FOCUS_RING,
            )}
          >
            <PresetPreview preset={preset} map={map} centered={centered} className={large ? 'mx-auto w-full max-w-48' : 'mx-auto w-24'} />
            <span className="text-[13px] font-semibold text-(--sp-ink-1)">{preset.label}</span>
            <span className="text-xs text-(--sp-ink-2)">{presetDescription(preset)}</span>
            {selected === preset.name ? <Badge tone="brand" size="sm">Seleccionado</Badge> : null}
          </button>
        ))}
      </div>
    </DialogContent>
  );
}
