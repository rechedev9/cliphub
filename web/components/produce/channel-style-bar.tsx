'use client';

import { BookmarkCheck, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { currentEdition } from '@/lib/edition-routes';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

export type ChannelStyleBarProps = {
  hasStyle: boolean;
  disabled?: boolean;
  saving?: boolean;
  detail?: string;
  onApply: () => void;
  onSave: () => void;
};

export function ChannelStyleBar({
  hasStyle,
  disabled = false,
  saving = false,
  detail,
  onApply,
  onSave,
}: ChannelStyleBarProps): ReactNode {
  if (currentEdition() !== 'desktop') return null;

  return (
    <Surface level="z3" radius="card" aria-label="Estilo de mi canal" className="flex flex-col gap-2.5 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-(--sp-ink-1)">Mi estilo</span>
        {hasStyle ? (
          <span className="text-xs text-(--sp-ink-3)">Guardado en este PC</span>
        ) : null}
      </div>
      {detail ? <p className="text-xs text-(--sp-ink-2)">{detail}</p> : null}
      <ChannelStyleActions hasStyle={hasStyle} disabled={disabled} saving={saving} onApply={onApply} onSave={onSave} />
    </Surface>
  );
}

export function ChannelStyleActions({
  hasStyle,
  disabled = false,
  saving = false,
  onApply,
  onSave,
}: Omit<ChannelStyleBarProps, 'detail'>): ReactNode {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || saving || !hasStyle}
        onClick={onApply}
      >
        <Sparkles aria-hidden />
        Aplicar mi estilo
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        loading={saving}
        loadingText="Guardando…"
        onClick={onSave}
      >
        <BookmarkCheck aria-hidden />
        Guardar como mi estilo
      </Button>
    </div>
  );
}
