'use client';

import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import type { CaptureHud, Preset } from '@/lib/api/types';
import { presetDescription } from '@/lib/preset-copy';
import { isParallax } from '@/lib/produce/short-draft';
import { styleChoices } from '@/lib/produce/short-styles';
import { Button } from '@/components/ds/button';
import { ShortStyleControls } from './short-style-controls';
import { StylePictures } from './style-pictures';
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
  const selected = isParallax(variant) ? 'parallax' : variant;
  const chosen = presets?.find((preset) => preset.name === selected);
  return (
    <>
      <StylePictures
        label="Todos los estilos"
        presets={styleChoices(presets ?? [])}
        selected={selected}
        map={map}
        centered={centered}
        disabled={disabled}
        onSelect={onSelect}
      />
      {chosen ? <p className="text-xs text-(--sp-ink-2)">{presetDescription(chosen)}</p> : null}
      <ShortStyleControls variant={variant} disabled={disabled} onSelect={onSelect} />
      {hudNote ? (
        <p className="text-xs text-(--sp-ink-2)">
          CS2 se graba sin HUD. Studio añade la kill feed centrada. Puedes desactivarla en «Sobre la jugada».
        </p>
      ) : null}
    </>
  );
}
