'use client';

import type { ReactNode } from 'react';
import { ChartColumn, ImageIcon } from 'lucide-react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { CHIP_SPACING, ChoiceDot, OptionBlock, OptionSection, type EditOptionProps } from './option-parts';
import { PlayerCardOptions } from './player-card-options';

export function CardOptions({ value, onChange, disabled, jobId }: EditOptionProps & { jobId: string }): ReactNode {
  return (
    <OptionSection>
      <OptionBlock label="Cartas de jugador">
        <PlayerCardOptions value={value} onChange={onChange} disabled={disabled} jobId={jobId} />
      </OptionBlock>

      <OptionBlock label="Tarjeta final">
        <ToggleGroup
          type="multiple"
          value={value.statsCard && !value.endCard ? ['stats-card'] : []}
          onValueChange={(items) => onChange({ ...value, statsCard: items.includes('stats-card') })}
          disabled={disabled || value.endCard !== undefined}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="stats-card" aria-label="Estadísticas del jugador">
            <ChartColumn className="size-4" />
            Estadísticas del jugador
          </ToggleGroupItem>
        </ToggleGroup>
        <p className="text-body-sm text-fg-3">
          {value.endCard
            ? 'La carta de jugador cierra el Short en su lugar.'
            : 'Cierra el Short con K/D, ADR, HS % y el rating de ClipHub del jugador. Si FACEIT tiene sus datos, añade su nivel, su porcentaje de victorias y su mejor mapa.'}
        </p>
      </OptionBlock>
    </OptionSection>
  );
}

export function CoverOptions({ value, onChange, disabled }: EditOptionProps): ReactNode {
  return (
    <OptionSection>
      <OptionBlock label="Portada" choice="one">
        <ToggleGroup
          type="single"
          value={value.coverStrategy}
          onValueChange={(next) => {
            if (next === 'generated-gameplay' || next === 'no-cover') onChange({ ...value, coverStrategy: next });
          }}
          disabled={disabled}
          variant="outline"
          spacing={CHIP_SPACING}
          className="flex-wrap"
        >
          <ToggleGroupItem value="generated-gameplay" aria-label="Fotograma del vídeo" className="group/choice">
            <ChoiceDot />
            <ImageIcon className="size-4" />
            Fotograma del vídeo
          </ToggleGroupItem>
          <ToggleGroupItem value="no-cover" aria-label="No generar portada" className="group/choice">
            <ChoiceDot />
            Sin portada
          </ToggleGroupItem>
        </ToggleGroup>
        {value.coverCard && value.coverStrategy !== 'no-cover' && value.format === 'short-9x16' ? (
          <p className="text-body-sm text-fg-3">La carta de jugador va encima del fotograma.</p>
        ) : null}
      </OptionBlock>
    </OptionSection>
  );
}
