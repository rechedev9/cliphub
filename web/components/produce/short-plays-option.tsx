'use client';

import type { ReactNode } from 'react';
import { Clapperboard, Zap } from 'lucide-react';
import type { Play } from '@/lib/api/types';
import { isFilterActive, type PlayFilter, type PlayFilterOptions } from '@/lib/produce/play-filter';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';
import { PlayList } from '@/components/clips/play-list';
import { PlayFilmstrip, type PlayFilmstripProps } from './play-filmstrip';
import { PlayFilters } from './play-filters';

export type ShortPlaysOptionProps = {
  plays: Play[];
  positions: ReadonlyMap<string, number>;
  selectedIds: ReadonlySet<string>;
  visibleIds: ReadonlySet<string>;
  hiddenSelected: number;
  deathReel: boolean;
  tone: 'short' | 'summary';
  targetMinutes: number;
  disabled: boolean;
  filters: { options: PlayFilterOptions; value: PlayFilter; onChange: (next: PlayFilter) => void };
  clashes?: ReadonlyMap<string, string> | undefined;
  notes?: ReadonlyMap<string, string> | undefined;
  onFitTarget?: (() => void) | undefined;
  direct?: { several: boolean; busy: boolean; available: boolean; onDirect: () => void } | undefined;
  order: PlayFilmstripProps;
  onUndo?: (() => void) | undefined;
  directNote: string | null;
  onToggle: (playId: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  onKeepVisible: () => void;
};

export function ShortPlaysOption({
  plays,
  positions,
  selectedIds,
  visibleIds,
  hiddenSelected,
  deathReel,
  tone,
  targetMinutes,
  disabled,
  filters,
  clashes,
  notes,
  onFitTarget,
  direct,
  order,
  onUndo,
  directNote,
  onToggle,
  onSelectAll,
  onClear,
  onKeepVisible,
}: ShortPlaysOptionProps): ReactNode {
  return (
    <>
      <PlayFilmstrip {...order} />
      {onUndo ? (
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onUndo}>
          Deshacer selección
        </Button>
      ) : null}
      {directNote ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {directNote}
        </p>
      ) : null}
      <PlayList
        plays={plays}
        positions={positions}
        selectedIds={selectedIds}
        title={deathReel ? 'Muertes' : 'Jugadas'}
        tone={tone}
        toolbar={
          <div className="flex flex-wrap gap-2">
            {onFitTarget ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabled || visibleIds.size === 0}
                title={
                  deathReel
                    ? `Deja elegidas las muertes que caben en ${targetMinutes} min. Cambia la selección actual.`
                    : `Cambia la selección por las mejores jugadas que caben en ${targetMinutes} min, contando la repetición si está activa.`
                }
                onClick={onFitTarget}
              >
                <Zap aria-hidden />
                {deathReel ? `Ajustar a ${targetMinutes} min` : `Elegir las mejores (${targetMinutes} min)`}
              </Button>
            ) : null}
            {direct ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabled || !direct.available}
                loading={direct.busy}
                loadingText="Eligiendo…"
                title={
                  direct.several
                    ? 'Elige jugadores y jugadas como un observador: clutches, duelos, la bomba y las rachas, sin dos vistas a la vez.'
                    : `Elige las mejores jugadas en unos ${targetMinutes} min, como un observador: clutches, duelos, la bomba y las rachas.`
                }
                onClick={direct.onDirect}
              >
                <Clapperboard aria-hidden />
                {isFilterActive(filters.value) ? 'Elegir en toda la partida' : 'Elegir automáticamente'}
              </Button>
            ) : null}
          </div>
        }
        filters={<PlayFilters options={filters.options} value={filters.value} disabled={disabled} onChange={filters.onChange} />}
        visibleIds={visibleIds}
        emptyFiltered={
          <Surface level="z2" radius="card" className="p-4 text-xs text-(--sp-ink-2)">
            Ninguna jugada cumple estos filtros. Las elegidas siguen en el vídeo.
          </Surface>
        }
        counter={
          <span className="font-mono tabular-nums">
            {selectedIds.size} de {plays.length}
            {hiddenSelected > 0
              ? ` · ${hiddenSelected} ${hiddenSelected === 1 ? 'elegida oculta' : 'elegidas ocultas'} por el filtro`
              : null}
          </span>
        }
        clashes={clashes}
        notes={notes}
        onToggle={onToggle}
        onSelectAll={onSelectAll}
        onClear={onClear}
        onKeepVisible={hiddenSelected > 0 ? onKeepVisible : undefined}
      />
    </>
  );
}
