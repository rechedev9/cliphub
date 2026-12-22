'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Info, Pin, PinOff, Play, Search, TriangleAlert } from 'lucide-react';
import type { LeaderboardMetric, LeaderboardRow } from '@/lib/api/baseline';
import { RATING_FORMULA_TEXT, RATING_LABEL } from '@/lib/analysis/rating';
import { playerHref } from '@/lib/clips/routes';
import { RANKING_COLUMNS, libraryRoleText, roleChips } from '@/lib/ranking/columns';
import {
  LOW_SAMPLE_ROUNDS,
  cellValue,
  lowSample,
  naturalDir,
  playerRoundsHref,
  type PinnedPlayer,
  type RankingEntry,
  type RankingSort,
  type RankingState,
} from '@/lib/ranking/ranking';
import { PlayerAvatar } from '@/components/players/player-avatar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RoleChip } from '@/components/ui/role-chip';
import { cn } from '@/lib/utils';

/** The sorted column reads as a slightly lighter band down the table. */
const BAND = 'bg-surface-3/50';
/** Role pairs sit under the nick as plain coloured text, not boxed chips. */
const ROLE_PAIR = 'min-h-0 border-transparent bg-transparent px-0 py-0 font-semibold';
const CAPS = 'text-meta font-semibold tracking-widest text-fg-3 uppercase';

function subtitle(row: LeaderboardRow): string {
  const matches = `${row.matches} ${row.matches === 1 ? 'partida' : 'partidas'}`;
  return row.team === undefined ? matches : `${row.team} · ${matches}`;
}

function ariaSort(active: boolean, dir: 'asc' | 'desc'): 'ascending' | 'descending' | 'none' {
  if (!active) return 'none';
  return dir === 'asc' ? 'ascending' : 'descending';
}

function SortHeader({ column, state, onSort }: { column: (typeof RANKING_COLUMNS)[number]; state: RankingState; onSort: (sort: RankingSort) => void }): ReactNode {
  const active = state.sort === column.sort;
  const dir = state.dir ?? naturalDir(column.sort);
  const Arrow = dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={ariaSort(active, dir)} className={cn('px-1 py-2.5 text-center whitespace-nowrap 2xl:px-2', CAPS, active && cn(BAND, 'text-fg-1'))}>
      <button
        type="button"
        title={column.title}
        onClick={() => onSort(column.sort)}
        className={cn(
          'inline-flex items-center gap-1 rounded-sm outline-none hover:text-fg-1 focus-visible:ring-[3px] focus-visible:ring-ring/50',
          active && 'text-fg-1',
        )}
      >
        {column.header}
        {active ? <Arrow aria-hidden className="size-3" /> : null}
      </button>
      {column.sort === 'rating' ? <RatingHelp /> : null}
    </th>
  );
}

function RatingHelp(): ReactNode {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Cómo se calcula el ${RATING_LABEL}`}
          className="ml-1 inline-grid size-6 place-items-center rounded-sm align-middle text-fg-3 outline-none hover:text-fg-1 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Info aria-hidden className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 p-3 text-body-sm text-fg-2">
        {RATING_FORMULA_TEXT}
      </PopoverContent>
    </Popover>
  );
}

function PinButton({ pin, pinned, onToggle }: { pin: PinnedPlayer; pinned: boolean; onToggle: (pin: PinnedPlayer) => void }): ReactNode {
  const Icon = pinned ? PinOff : Pin;
  return (
    <button
      type="button"
      aria-pressed={pinned}
      aria-label={pinned ? `Dejar de fijar a ${pin.name}` : `Fijar a ${pin.name}`}
      title={pinned ? 'Dejar de fijar' : 'Fijar arriba'}
      onClick={() => onToggle(pin)}
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-sm text-fg-3 outline-none hover:text-fg-1 focus-visible:ring-[3px] focus-visible:ring-ring/50',
        pinned && 'text-primary',
      )}
    >
      <Icon aria-hidden className="size-3.5" />
    </button>
  );
}

function PlayerRow({
  columns,
  entry,
  state,
  boardMetric,
  onPin,
}: {
  columns: typeof RANKING_COLUMNS;
  entry: RankingEntry;
  state: RankingState;
  boardMetric: LeaderboardMetric;
  onPin: (pin: PinnedPlayer) => void;
}): ReactNode {
  const { row } = entry;
  const pin: PinnedPlayer = entry.pinned ?? { steamid64: row?.steamid64 ?? '', name: row?.name ?? '' };
  const name = row?.name ?? pin.name;
  const steamId = row?.steamid64 ?? pin.steamid64;
  const chips = row === null ? [] : roleChips(row, state.scope.side);
  const libraryRole = row === null ? '' : libraryRoleText(row.library_role);
  const href = row === null ? null : playerRoundsHref(row, name);
  return (
    <tr className={cn('h-[45px] border-t border-border-subtle', entry.pinned && 'bg-surface-3/30')}>
      <td className="w-12 px-2 py-1 text-center font-semibold text-fg-2 tabular-nums">{entry.place ?? ''}</td>
      <td className="sticky left-0 z-10 min-w-48 max-w-64 bg-surface-2 px-2 py-1.5">
        <div className="flex items-center gap-1.5">
          <PinButton pin={{ steamid64: steamId, name }} pinned={entry.pinned !== null} onToggle={onPin} />
          <PlayerAvatar nickname={name} playerID={steamId} size={28} />
          <div className="flex min-w-0 flex-1 flex-col">
            {row?.team === undefined ? (
              <Link href={playerHref(steamId)} title={name} className="truncate font-bold text-fg-1 hover:underline">
                {name}
              </Link>
            ) : (
              <span title={name} className="truncate font-bold text-fg-1">
                {name}
              </span>
            )}
            {row === null ? (
              <span className="truncate text-meta text-fg-3">Bajo el mínimo de rondas con este filtro</span>
            ) : (
              <span className="truncate text-meta text-fg-3" title={subtitle(row)}>
                {subtitle(row)}
              </span>
            )}
            {chips.length === 0 && libraryRole === '' ? null : (
              <span className="flex flex-wrap items-center gap-x-2">
                {chips.map((chip) => (
                  <RoleChip key={chip.side} side={chip.side} label={chip.label} breakdown={chip.breakdown} className={ROLE_PAIR} />
                ))}
                {libraryRole === '' ? null : <RoleChip label={libraryRole} className={ROLE_PAIR} />}
              </span>
            )}
          </div>
        </div>
      </td>
      {columns.map((column) => {
        const value = row === null ? null : cellValue({ row, sort: column.sort, boardMetric });
        return (
          <td key={column.sort} className={cn('px-1 py-1 text-center font-bold whitespace-nowrap 2xl:px-2 text-fg-1 tabular-nums', state.sort === column.sort && BAND)}>
            {value === null ? <span className="text-fg-4">-</span> : column.format(value)}
            {column.sort === 'rounds' && row !== null && lowSample(row) ? (
              <TriangleAlert
                aria-label={`Menos de ${LOW_SAMPLE_ROUNDS} rondas: las cifras son una lectura aproximada`}
                className="ml-1 inline size-3 text-fg-3"
              />
            ) : null}
          </td>
        );
      })}
      <td className="px-2 py-1 text-center">
        {href === null ? null : (
          <Link
            href={href}
            className="inline-flex h-8 items-center gap-1 rounded-sm px-2 text-body-sm whitespace-nowrap text-fg-1 outline-none hover:bg-surface-3 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Play aria-hidden className="size-3" />
            Ver sus rondas
          </Link>
        )}
      </td>
    </tr>
  );
}

const RANKING_PAGE_SIZE = 50;

export function RankingTable({
  entries,
  state,
  boardMetric,
  onSort,
  onPin,
}: {
  entries: readonly RankingEntry[];
  state: RankingState;
  boardMetric: LeaderboardMetric;
  onSort: (sort: RankingSort) => void;
  onPin: (pin: PinnedPlayer) => void;
}): ReactNode {
  const [hidden, setHidden] = useState<RankingSort[]>([]);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(RANKING_PAGE_SIZE);
  const columns = RANKING_COLUMNS.filter(({ sort }) => sort === state.sort || !hidden.includes(sort));
  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('es');
    if (q === '') return entries;
    return entries.filter((entry) => {
      const name = (entry.row?.name ?? entry.pinned?.name ?? '').toLocaleLowerCase('es');
      const team = (entry.row?.team ?? '').toLocaleLowerCase('es');
      return name.includes(q) || team.includes(q);
    });
  }, [entries, search]);
  const shown = filtered.slice(0, visibleCount);
  const remaining = filtered.length - shown.length;

  return (
    <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <details className="text-[13px] text-fg-2">
        <summary className="w-fit cursor-pointer py-1.5">Columnas · {columns.length} de {RANKING_COLUMNS.length}</summary>
        <div className="flex flex-wrap gap-x-4 gap-y-2 py-2">
          {RANKING_COLUMNS.map(({ sort, header, title }) => (
            <label key={sort} title={title} className="flex items-center gap-1">
              <input type="checkbox" checked={sort === state.sort || !hidden.includes(sort)} disabled={sort === state.sort}
                onChange={() => setHidden((prev) => prev.includes(sort) ? prev.filter((key) => key !== sort) : [...prev, sort])} />
              {header}
            </label>
          ))}
          <button type="button" className="underline" onClick={() => setHidden([])}>Ver todas</button>
        </div>
      </details>
      <label className="relative flex w-full max-w-xs items-center">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 size-3.5 text-fg-3" />
        <input
          type="search"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setVisibleCount(RANKING_PAGE_SIZE);
          }}
          placeholder="Buscar jugador o equipo…"
          aria-label="Buscar jugador o equipo en el ranking"
          className="h-8 w-full rounded-md border border-border bg-surface-1 pr-2.5 pl-8 text-body-sm text-fg-1 placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-ring"
        />
      </label>
    </div>
    <div className="studio-panel overflow-x-auto" role="region" aria-label="Ranking, desplázate para ver más estadísticas" tabIndex={0}>
      <table aria-label="Ranking de jugadores" className="w-full text-body-sm">
        <thead>
          <tr>
            <th scope="col" className={cn('w-12 px-2 py-2.5 text-center', CAPS)}>
              Rank
            </th>
            <th scope="col" className={cn('sticky left-0 z-10 min-w-48 bg-surface-2 px-2 py-2.5 text-left', CAPS)}>
              Jugador
            </th>
            {columns.map((column) => (
              <SortHeader key={column.sort} column={column} state={state} onSort={onSort} />
            ))}
            <th scope="col" className="px-2 py-1.5">
              <span className="sr-only">Rondas en el Replay</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 ? (
            <tr>
              <td colSpan={columns.length + 3} className="px-4 py-8 text-center text-body-sm text-fg-3">
                Ningún jugador o equipo coincide con «{search.trim()}».
              </td>
            </tr>
          ) : (
            shown.map((entry) => (
              <PlayerRow
                key={entry.row?.steamid64 ?? entry.pinned?.steamid64}
                entry={entry}
                columns={columns}
                state={state}
                boardMetric={boardMetric}
                onPin={onPin}
              />
            ))
          )}
        </tbody>
      </table>
    </div>
    {filtered.length > RANKING_PAGE_SIZE ? (
      <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-fg-3">
        <span className="tabular-nums">
          Mostrando {shown.length} de {filtered.length} jugadores
        </span>
        {remaining > 0 ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setVisibleCount((current) => current + RANKING_PAGE_SIZE)}
              className="rounded-md border border-border bg-surface-2 px-3 py-1.5 text-body-sm font-medium text-fg-1 transition-colors hover:bg-surface-3"
            >
              Mostrar {Math.min(RANKING_PAGE_SIZE, remaining)} más
            </button>
            <button
              type="button"
              onClick={() => setVisibleCount(filtered.length)}
              className="rounded-md px-2.5 py-1.5 text-body-sm text-fg-2 transition-colors hover:text-fg-1"
            >
              Ver todos
            </button>
          </div>
        ) : null}
      </div>
    ) : null}
    </>
  );
}
