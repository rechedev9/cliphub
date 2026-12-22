'use client';

import { useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import type { CaptureHud, Preset } from '@/lib/api/types';
import { isParallax } from '@/lib/produce/short-draft';
import { Button } from '@/components/ds/button';
import { Dialog, DialogTrigger } from '@/components/ds/dialog';
import { Select } from '@/components/ds/select';
import { ShortStyleComparison } from './short-style-comparison';
import { ShortStyleControls } from './short-style-controls';
import { SummaryStylePicker } from './summary-options';

export type ShortStyleOptionProps = {
  presets: readonly Preset[] | null;
  variant: string | null;
  map: string;
  centered: boolean;
  hudNote: boolean;
  disabled: boolean;
  summaryHud: CaptureHud | null;
  onSummaryHud: (hud: CaptureHud) => void;
  onSelect: (name: string) => void;
  onRetry: () => void;
};

export function ShortStyleOption({
  presets,
  variant,
  map,
  centered,
  hudNote,
  disabled,
  summaryHud,
  onSummaryHud,
  onSelect,
  onRetry,
}: ShortStyleOptionProps): ReactNode {
  const [comparing, setComparing] = useState(false);
  if (presets !== null && presets.length === 0) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--sp-ink-2)">
        <span>No se pudieron cargar los estilos.</span>
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw aria-hidden />
          Reintentar
        </Button>
      </div>
    );
  }
  if (summaryHud !== null) {
    return <SummaryStylePicker value={summaryHud} disabled={disabled} onChange={onSummaryHud} />;
  }
  const choices = presets?.filter((preset) => !isParallax(preset.name) || preset.name === 'parallax') ?? [];
  const selected = isParallax(variant) ? 'parallax' : variant;
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <Select
          aria-label="Estilo"
          value={selected ?? ''}
          disabled={disabled || presets === null}
          onChange={(event) => onSelect(event.target.value)}
        >
          {presets === null ? <option value="">Cargando estilos…</option> : null}
          {choices.map((preset) => (
            <option key={preset.name} value={preset.name}>
              {preset.label}
            </option>
          ))}
        </Select>
        {presets?.some((preset) => preset.name === variant) ? (
          <Dialog open={comparing} onOpenChange={setComparing}>
            <DialogTrigger asChild>
              <Button type="button" variant="ghost" size="sm" disabled={disabled}>
                Comparar estilos
              </Button>
            </DialogTrigger>
            <ShortStyleComparison
              map={map}
              centered={centered}
              presets={choices}
              selected={selected}
              busy={disabled}
              onSelect={(name) => {
                if (name !== selected) onSelect(name);
                setComparing(false);
              }}
            />
          </Dialog>
        ) : null}
      </div>
      <ShortStyleControls variant={variant} disabled={disabled} onSelect={onSelect} />
      {hudNote ? (
        <p className="text-xs text-(--sp-ink-2)">
          CS2 se graba sin HUD. Studio añade la kill feed centrada. Puedes desactivarla en «Sobre la jugada».
        </p>
      ) : null}
    </>
  );
}
