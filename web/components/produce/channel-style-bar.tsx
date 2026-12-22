'use client';

import { BookmarkCheck, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ds/button';

export type ChannelStyleActionsProps = {
  hasStyle: boolean;
  disabled?: boolean;
  saving?: boolean;
  onApply: () => void;
  onSave: () => void;
};

export function ChannelStyleActions({
  hasStyle,
  disabled = false,
  saving = false,
  onApply,
  onSave,
}: ChannelStyleActionsProps): ReactNode {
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
