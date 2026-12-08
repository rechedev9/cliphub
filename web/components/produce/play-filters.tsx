'use client';

import type { ReactNode } from 'react';
import type { PlaySide } from '@/lib/api/types';
import { prettifyWeapon } from '@/lib/api/map';
import { isFilterActive, NO_PLAY_FILTER, type PlayFilter, type PlayFilterOptions, type PlayKindFilter } from '@/lib/produce/play-filter';
import { cn } from '@/lib/utils';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Select } from '@/components/ds/select';

const ANY_WEAPON = 'any';
const ANY_PLAYER = 'any';
const KIND_LABELS: Record<PlayKindFilter, string> = {
  clutch: 'Clutch',
  clutch_won: 'Clutch ganado',
  ace: 'Ace',
  fast_double: 'Doble rápida',
  fast_triple: 'Triple en 10 s',
  fast_quad: 'Cuádruple en 15 s',
  fast_ace: 'Ace en 45 s',
  noscope: 'Noscope',
  through_smoke: 'A través de humo',
  attacker_blind: 'Cegado',
  entry: 'Entry',
  retake: 'Retake',
  eco_win: 'Eco ganada',
  flick: 'Flick',
  decisive_round: 'Ronda decisiva',
};

export type PlayFiltersProps = {
  options: PlayFilterOptions;
  value: PlayFilter;
  disabled?: boolean;
  onChange: (next: PlayFilter) => void;
};

export function PlayFilters({ options, value, disabled = false, onChange }: PlayFiltersProps): ReactNode {
  const { weapons, kinds, sides, players } = options;
  if (players.length < 2 && weapons.length < 2 && kinds.length === 0 && sides.length < 2) return null;

  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      {players.length >= 2 ? (
        <div className="min-w-40">
          <Select
            aria-label="Jugador"
            value={value.player ?? ANY_PLAYER}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, player: event.target.value === ANY_PLAYER ? null : event.target.value })}
          >
            <option value={ANY_PLAYER}>Todos los jugadores</option>
            {players.map((player) => (
              <option key={player.steamId} value={player.steamId}>
                {player.name}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      {weapons.length >= 2 ? (
        <div className="min-w-36">
          <Select
            aria-label="Arma"
            value={value.weapon ?? ANY_WEAPON}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, weapon: event.target.value === ANY_WEAPON ? null : event.target.value })}
          >
            <option value={ANY_WEAPON}>Todas las armas</option>
            {weapons.map((weapon) => (
              <option key={weapon} value={weapon}>
                Solo {prettifyWeapon(weapon)}
              </option>
            ))}
          </Select>
        </div>
      ) : null}

      {kinds.length > 0 ? (
        <div role="group" aria-label="Tipo de jugada" className="flex flex-wrap gap-1.5">
          {kinds.map((kind) => {
            const active = value.kind === kind;
            return (
              <button
                key={kind}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onChange({ ...value, kind: active ? null : kind })}
                className={cn(
                  'h-7 rounded-[var(--sp-radius-control)] border px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
                  active
                    ? 'border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-1)'
                    : 'border-(--sp-hairline) bg-(--sp-surface-card) text-(--sp-ink-2) hover:text-(--sp-ink-1)',
                  DS_FOCUS_RING,
                )}
              >
                {KIND_LABELS[kind]}
              </button>
            );
          })}
        </div>
      ) : null}

      {sides.length >= 2 ? (
        <div role="group" aria-label="Lado" className="flex flex-wrap gap-1.5">
          {sides.map((side) => {
            const active = value.side === side;
            return (
              <button
                key={side}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                aria-label={`Solo lado ${side}`}
                onClick={() => onChange({ ...value, side: active ? null : (side as PlaySide) })}
                className={cn(
                  'h-7 rounded-[var(--sp-radius-control)] border px-2.5 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-45',
                  active
                    ? 'border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-1)'
                    : 'border-(--sp-hairline) bg-(--sp-surface-card) text-(--sp-ink-2) hover:text-(--sp-ink-1)',
                  DS_FOCUS_RING,
                )}
              >
                {side}
              </button>
            );
          })}
        </div>
      ) : null}

      {isFilterActive(value) ? (
        <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(NO_PLAY_FILTER)}>
          Quitar filtros
        </Button>
      ) : null}
    </div>
  );
}
