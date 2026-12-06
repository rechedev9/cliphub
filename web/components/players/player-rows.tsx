'use client';

import { useState, type ReactNode } from 'react';
import { Search, UserCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Select } from '@/components/ds/select';
import { CountryFlag } from './country-flag';
import { LevelBadge } from './level-badge';
import { PlayerAvatar } from './player-avatar';

const SORT = { elo: 'elo', name: 'name' } as const;

export type RailPlayer = {
  id: string;
  nickname: string;
  avatar?: string;
  country?: string;
  skill_level?: number;
  elo?: number;
  rank?: number;
};

export function PlayerRows({ players, label, selectedID, onSelect, empty, followedIDs, footer }: {
  players: readonly RailPlayer[];
  label: string;
  selectedID: string | null;
  onSelect: (id: string) => void;
  empty: string;
  followedIDs?: ReadonlySet<string>;
  footer?: ReactNode;
}): ReactNode {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<string>(SORT.elo);
  const needle = query.trim().toLocaleLowerCase();
  const filtered = players.filter((player) => player.nickname.toLocaleLowerCase().includes(needle));
  filtered.sort((a, b) => {
    if (sort === SORT.name) return a.nickname.localeCompare(b.nickname);
    return (b.elo ?? -1) - (a.elo ?? -1) || (a.rank ?? 0) - (b.rank ?? 0) || a.nickname.localeCompare(b.nickname);
  });

  return (
    <>
      <div className="flex gap-2 px-3 pb-3">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-2 left-2.5 size-4 text-(--sp-ink-3)" />
          <Input
            aria-label={`Buscar jugador en ${label}`}
            placeholder="Buscar jugador"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-8"
          />
        </div>
        <div className="w-24 shrink-0">
          <Select aria-label="Ordenar jugadores" value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value={SORT.elo}>ELO ↓</option>
            <option value={SORT.name}>A-Z</option>
          </Select>
        </div>
      </div>

      <nav
        aria-label={`Jugadores de ${label}`}
        className="max-h-72 overflow-y-auto overscroll-contain border-t border-(--sp-hairline) lg:max-h-[min(36rem,calc(100dvh-16rem))]"
      >
        {filtered.map((player) => {
          const active = selectedID === player.id;
          return (
            <button
              key={player.id}
              type="button"
              onClick={() => onSelect(player.id)}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'flex min-h-14 w-full items-center gap-2.5 border-b border-(--sp-hairline) px-3 py-2.5 text-left transition-colors last:border-b-0 hover:bg-(--sp-surface-elevated)',
                DS_FOCUS_RING,
                active && 'bg-(--sp-surface-elevated) shadow-[inset_2px_0_0_var(--sp-brand-pulse)]',
              )}
            >
              {player.rank === undefined ? (
                <PlayerAvatar nickname={player.nickname} playerID={player.id} avatar={player.avatar} size={34} />
              ) : (
                <span className="w-7 shrink-0 text-right font-mono text-xs font-semibold text-(--sp-ink-2) tabular-nums">
                  <span className="sr-only">Puesto </span>
                  {player.rank}
                </span>
              )}
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <CountryFlag code={player.country} />
                <span className="truncate text-[13px] font-medium text-(--sp-ink-1)" title={player.nickname}>
                  {player.nickname}
                </span>
                {followedIDs?.has(player.id) ? (
                  <>
                    <UserCheck aria-hidden className="size-3.5 shrink-0 text-(--sp-success)" />
                    <span className="sr-only">, seguido</span>
                  </>
                ) : null}
              </span>
              <LevelBadge level={player.skill_level} />
              <span className="w-16 shrink-0 text-right font-mono text-xs text-(--sp-ink-1) tabular-nums">
                {player.elo ?? '-'} <span className="text-(--sp-ink-3)">ELO</span>
              </span>
            </button>
          );
        })}
        {filtered.length === 0 ? (
          <p role="status" className="px-4 py-8 text-center text-[13px] text-(--sp-ink-2)">
            {players.length === 0 ? empty : 'No hay jugadores que coincidan con tu búsqueda.'}
          </p>
        ) : null}
      </nav>
      {footer}
    </>
  );
}
