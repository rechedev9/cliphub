'use client';

import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, RefreshCw } from 'lucide-react';
import type { FaceitMatch, FaceitMatchStats } from '@/lib/api/faceit';
import { currentEdition } from '@/lib/edition-routes';
import { formatDecimal, formatShortDate, prettyMapName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { Button as DsButton } from '@/components/ds/button';
import { Select as DsSelect } from '@/components/ds/select';
import { Surface } from '@/components/ds/surface';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ALL = 'all';
const UNKNOWN = 'unknown';
const PAGE_SIZE = 10;
const HEAD = 'px-2 py-3 text-body-sm font-medium whitespace-nowrap text-fg-2 @[44rem]/matches:px-3';
const CELL = 'px-2 py-1 text-body-sm whitespace-nowrap tabular-nums text-fg-2 @[44rem]/matches:px-3';
const DS_HEAD = 'px-3 py-2.5 text-xs font-medium whitespace-nowrap text-(--sp-ink-3)';
const DS_CELL = 'px-3 py-2 text-[13px] whitespace-nowrap tabular-nums text-(--sp-ink-2)';
const COLUMNS = [
  ['Partida', 'text-left'], ['Resultado', 'text-left'],
  ['K / D / A', 'text-right'], ['K/D', 'text-right'], ['ADR', 'text-right'], ['HS', 'text-right'],
] as const;

const RESULTS = {
  win: { label: 'Victoria', tone: 'text-outcome-win', dsTone: 'text-(--sp-success)' },
  loss: { label: 'Derrota', tone: 'text-outcome-loss', dsTone: 'text-(--sp-danger)' },
  unknown: { label: 'Sin resultado', tone: 'text-fg-3', dsTone: 'text-(--sp-ink-3)' },
} as const;

export function MatchHistory({ matches, refreshing, onRefresh }: {
  matches: FaceitMatch[];
  refreshing: boolean;
  onRefresh: () => void;
}): ReactNode {
  if (currentEdition() === 'desktop') {
    return <DesktopMatchHistory matches={matches} refreshing={refreshing} onRefresh={onRefresh} />;
  }
  return <WebMatchHistory matches={matches} refreshing={refreshing} onRefresh={onRefresh} />;
}

function DesktopMatchHistory({ matches, refreshing, onRefresh }: {
  matches: FaceitMatch[];
  refreshing: boolean;
  onRefresh: () => void;
}): ReactNode {
  const [map, setMap] = useState(ALL);
  const [result, setResult] = useState(ALL);
  const [page, setPage] = useState(1);
  const maps = [...new Set(matches.flatMap((match) => (match.stats?.map ? [match.stats.map] : [])))].sort();
  const filtered = matches.filter((match) => (map === ALL || match.stats?.map === map)
    && (result === ALL || (match.stats?.result ?? UNKNOWN) === result));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);

  return (
    <section aria-labelledby="match-history-heading" aria-busy={refreshing} className="@container/history min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h3 id="match-history-heading" className="text-[15px] font-semibold text-(--sp-ink-1)">
            Historial de partidas
          </h3>
          <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">{matches.length} partidas</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="w-44">
            <DsSelect
              aria-label="Filtrar por mapa"
              value={map}
              onChange={(event) => {
                setMap(event.target.value);
                setPage(1);
              }}
            >
              <option value={ALL}>Todos los mapas</option>
              {maps.map((value) => (
                <option key={value} value={value}>{prettyMapName(value)}</option>
              ))}
            </DsSelect>
          </div>
          <div className="w-44">
            <DsSelect
              aria-label="Filtrar por resultado"
              value={result}
              onChange={(event) => {
                setResult(event.target.value);
                setPage(1);
              }}
            >
              <option value={ALL}>Todos los resultados</option>
              <option value="win">Victorias</option>
              <option value="loss">Derrotas</option>
              <option value={UNKNOWN}>Sin resultado</option>
            </DsSelect>
          </div>
          <DsButton
            type="button"
            variant="secondary"
            size="icon"
            aria-label="Actualizar partidas"
            disabled={refreshing}
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden className={cn('size-3.5', refreshing && 'animate-spin motion-reduce:animate-none')} />
          </DsButton>
        </div>
      </div>

      <Surface level="z1" radius="card" className="hidden overflow-hidden @[670px]/history:block">
        <div className="overflow-x-auto" role="region" aria-label="Tabla de partidas" tabIndex={0}>
          <table className="w-full border-collapse">
            <caption className="sr-only">Partidas recientes de FACEIT. Abre una sala para descargar su demo.</caption>
            <thead className="border-b border-(--sp-hairline) bg-(--sp-surface-elevated)/60">
              <tr>
                {COLUMNS.map(([heading, align]) => (
                  <th key={heading} scope="col" className={cn(DS_HEAD, align)}>{heading}</th>
                ))}
                <th scope="col" className={cn(DS_HEAD, 'text-right')}>
                  <span className="sr-only">Sala FACEIT</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((match) => (
                <DesktopMatchRow key={match.id} match={match} />
              ))}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length + 1} className="px-4 py-10 text-center text-[13px] text-(--sp-ink-2)">
                    No hay partidas con estos filtros.{' '}
                    <DsButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setMap(ALL);
                        setResult(ALL);
                        setPage(1);
                      }}
                    >
                      Restablecer filtros
                    </DsButton>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </Surface>

      <ul aria-label="Partidas recientes" className="grid gap-2.5 @[670px]/history:hidden">
        {visible.map((match) => (
          <DesktopMobileMatch key={match.id} match={match} />
        ))}
        {visible.length === 0 ? (
          <li>
            <Surface level="z1" radius="card" className="p-4 text-[13px] text-(--sp-ink-2)">
              No hay partidas con estos filtros.{' '}
              <DsButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setMap(ALL);
                  setResult(ALL);
                  setPage(1);
                }}
              >
                Restablecer filtros
              </DsButton>
            </Surface>
          </li>
        ) : null}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="font-mono text-xs text-(--sp-ink-3) tabular-nums">
          Mostrando {filtered.length === 0 ? 0 : start + 1}-{Math.min(start + PAGE_SIZE, filtered.length)} de {filtered.length} partidas
        </p>
        <nav aria-label="Paginación de partidas" className="flex items-center gap-1">
          <DsButton
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label="Página anterior"
            disabled={currentPage === 1}
            onClick={() => setPage(currentPage - 1)}
          >
            <ChevronLeft aria-hidden className="size-4" />
          </DsButton>
          {Array.from({ length: pages }, (_, index) => index + 1).map((number) => (
            <DsButton
              key={number}
              type="button"
              variant={number === currentPage ? 'primary' : 'ghost'}
              size="icon-sm"
              aria-label={`Página ${number}`}
              aria-current={number === currentPage ? 'page' : undefined}
              onClick={() => setPage(number)}
            >
              {number}
            </DsButton>
          ))}
          <DsButton
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label="Página siguiente"
            disabled={currentPage === pages}
            onClick={() => setPage(currentPage + 1)}
          >
            <ChevronRight aria-hidden className="size-4" />
          </DsButton>
        </nav>
      </div>
    </section>
  );
}

function DesktopMatchRow({ match }: { match: FaceitMatch }): ReactNode {
  const stats = match.stats;
  const map = prettyMapName(stats?.map ?? '') || 'Sin mapa';
  const score = match.score.for !== undefined && match.score.against !== undefined
    ? `${match.score.for}-${match.score.against}`
    : '-';
  return (
    <tr className="group h-12 border-b border-(--sp-hairline) transition-colors last:border-b-0 hover:bg-(--sp-surface-elevated)/70">
      <td className={DS_CELL}>
        <div className="flex items-center gap-2.5">
          <MapCover map={stats?.map ?? ''} className="h-8 w-11 shrink-0 rounded-[4px]" />
          <div>
            <p className="font-medium text-(--sp-ink-1)">{map}</p>
            <p className="text-xs text-(--sp-ink-3)">{match.finished_at ? formatShortDate(match.finished_at) : '-'}</p>
          </div>
        </div>
      </td>
      <td className={DS_CELL}>
        <div className="flex items-center gap-2">
          <span className="min-w-[5ch] text-right font-mono font-semibold text-(--sp-ink-1)">{score}</span>
          <FaceitResult result={stats?.result} desktop />
        </div>
      </td>
      <td className={cn(DS_CELL, 'text-right font-mono')}>
        {stats ? `${stats.kills} / ${stats.deaths} / ${stats.assists}` : '-'}
      </td>
      <td className={cn(DS_CELL, 'text-right font-mono', desktopKdTone(stats?.kd_ratio))}>
        {stats?.kd_ratio === undefined ? '-' : formatDecimal(stats.kd_ratio, 2)}
      </td>
      <td className={cn(DS_CELL, 'text-right font-mono', desktopAdrTone(stats?.adr))}>
        {stats?.adr !== undefined ? Math.round(stats.adr) : '-'}
      </td>
      <td className={cn(DS_CELL, 'text-right font-mono')}>
        {stats?.headshots_percent !== undefined ? `${Math.round(stats.headshots_percent)} %` : '-'}
      </td>
      <td className={cn(DS_CELL, 'text-right')}>
        <DsButton asChild variant="ghost" size="sm">
          <a href={match.room_url} target="_blank" rel="noreferrer" aria-label={`Abrir sala FACEIT de ${map}`}>
            <span>Abrir sala</span>
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </DsButton>
      </td>
    </tr>
  );
}

function DesktopMobileMatch({ match }: { match: FaceitMatch }): ReactNode {
  const stats = match.stats;
  const map = prettyMapName(stats?.map ?? '') || 'Sin mapa';
  const score = match.score.for !== undefined && match.score.against !== undefined
    ? `${match.score.for}-${match.score.against}`
    : '-';
  return (
    <li>
      <Surface level="z1" radius="card" className="p-3">
        <div className="flex items-center gap-2.5">
          <MapCover map={stats?.map ?? ''} className="h-9 w-12 shrink-0 rounded-[4px]" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-(--sp-ink-1)">{map}</p>
            <p className="text-xs text-(--sp-ink-3)">{match.finished_at ? formatShortDate(match.finished_at) : '-'}</p>
          </div>
          <FaceitResult result={stats?.result} desktop />
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2 border-y border-(--sp-hairline) py-2.5 text-xs tabular-nums">
          <div>
            <dt className="text-(--sp-ink-3)">K / D / A</dt>
            <dd className="mt-1 font-mono text-(--sp-ink-1)">{stats ? `${stats.kills} / ${stats.deaths} / ${stats.assists}` : '-'}</dd>
          </div>
          <div>
            <dt className="text-(--sp-ink-3)">K/D</dt>
            <dd className={cn('mt-1 font-mono text-(--sp-ink-1)', desktopKdTone(stats?.kd_ratio))}>
              {stats?.kd_ratio === undefined ? '-' : formatDecimal(stats.kd_ratio, 2)}
            </dd>
          </div>
          <div>
            <dt className="text-(--sp-ink-3)">ADR · HS</dt>
            <dd className="mt-1 font-mono text-(--sp-ink-1)">
              <span className={desktopAdrTone(stats?.adr)}>{stats?.adr !== undefined ? Math.round(stats.adr) : '-'}</span>
              {' · '}
              {stats?.headshots_percent !== undefined ? `${Math.round(stats.headshots_percent)} %` : '-'}
            </dd>
          </div>
        </dl>
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="font-mono text-[13px] font-semibold text-(--sp-ink-1) tabular-nums">{score}</span>
          <DsButton asChild variant="ghost" size="sm">
            <a href={match.room_url} target="_blank" rel="noreferrer" aria-label={`Abrir sala FACEIT de ${map}`}>
              Abrir sala
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </DsButton>
        </div>
      </Surface>
    </li>
  );
}

function desktopKdTone(kd: number | undefined): string {
  if (kd === undefined) return '';
  return kd >= 1 ? 'text-(--sp-success)' : 'text-(--sp-danger)';
}

function desktopAdrTone(adr: number | undefined): string {
  return adr !== undefined && adr >= 100 ? 'text-(--sp-success)' : '';
}

function WebMatchHistory({ matches, refreshing, onRefresh }: {
  matches: FaceitMatch[];
  refreshing: boolean;
  onRefresh: () => void;
}): ReactNode {
  const [map, setMap] = useState(ALL);
  const [result, setResult] = useState(ALL);
  const [page, setPage] = useState(1);
  const maps = [...new Set(matches.flatMap((match) => (match.stats?.map ? [match.stats.map] : [])))].sort();
  const filtered = matches.filter((match) => (map === ALL || match.stats?.map === map)
    && (result === ALL || (match.stats?.result ?? UNKNOWN) === result));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const visible = filtered.slice(start, start + PAGE_SIZE);

  return (
    <section aria-labelledby="match-history-heading" aria-busy={refreshing} className="@container/history min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h3 id="match-history-heading" className="text-body font-semibold text-fg-1">Historial de partidas</h3>
          <span className="text-body-sm text-fg-3">{matches.length} partidas</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Select value={map} onValueChange={(value) => { setMap(value); setPage(1); }}>
            <SelectTrigger aria-label="Filtrar por mapa" className="h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos los mapas</SelectItem>
              {maps.map((value) => <SelectItem key={value} value={value}>{prettyMapName(value)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={result} onValueChange={(value) => { setResult(value); setPage(1); }}>
            <SelectTrigger aria-label="Filtrar por resultado" className="h-10"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos los resultados</SelectItem>
              <SelectItem value="win">Victorias</SelectItem>
              <SelectItem value="loss">Derrotas</SelectItem>
              <SelectItem value={UNKNOWN}>Sin resultado</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon-sm" aria-label="Actualizar partidas" disabled={refreshing} onClick={onRefresh}>
            <RefreshCw aria-hidden className={cn('size-4', refreshing && 'animate-spin motion-reduce:animate-none')} />
          </Button>
        </div>
      </div>
      <div className="@container/matches hidden overflow-hidden rounded-lg border border-border @[40rem]/content:block">
        <div className="overflow-x-auto focus-visible:outline-primary" role="region" aria-label="Tabla de partidas" tabIndex={0}>
          <table className="w-full border-collapse">
            <caption className="sr-only">Partidas recientes de FACEIT. Abre una sala para descargar su demo.</caption>
            <thead className="bg-surface-3">
              <tr className="border-b border-border">
                {COLUMNS.map(([heading, align]) => (
                  <th key={heading} scope="col" className={cn(HEAD, align)}>{heading}</th>
                ))}
                <th scope="col" className={cn(HEAD, 'text-right')}><span className="sr-only">Sala FACEIT</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((match) => <MatchRow key={match.id} match={match} />)}
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length + 1} className="px-4 py-10 text-center text-body-sm text-fg-2">
                    No hay partidas con estos filtros.
                    <Button variant="link" onClick={() => { setMap(ALL); setResult(ALL); setPage(1); }}>Restablecer filtros</Button>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
      <ul aria-label="Partidas recientes" className="space-y-3 @[40rem]/content:hidden">
        {visible.map((match) => <MobileMatch key={match.id} match={match} />)}
        {visible.length === 0 ? (
          <li className="rounded-lg border border-border p-4 text-body-sm text-fg-2">
            No hay partidas con estos filtros.
            <Button variant="link" onClick={() => { setMap(ALL); setResult(ALL); setPage(1); }}>Restablecer filtros</Button>
          </li>
        ) : null}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-body-sm text-fg-3 tabular-nums">
          Mostrando {filtered.length === 0 ? 0 : start + 1}-{Math.min(start + PAGE_SIZE, filtered.length)} de {filtered.length} partidas
        </p>
        <nav aria-label="Paginación de partidas" className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Página anterior" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>
            <ChevronLeft aria-hidden className="size-4" />
          </Button>
          {Array.from({ length: pages }, (_, index) => index + 1).map((number) => (
            <Button
              key={number}
              variant={number === currentPage ? 'outline-primary' : 'outline'}
              size="icon-sm"
              aria-label={`Página ${number}`}
              aria-current={number === currentPage ? 'page' : undefined}
              onClick={() => setPage(number)}
              className="shadow-none"
            >
              {number}
            </Button>
          ))}
          <Button variant="outline" size="icon-sm" aria-label="Página siguiente" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>
            <ChevronRight aria-hidden className="size-4" />
          </Button>
        </nav>
      </div>
    </section>
  );
}

function MatchRow({ match }: { match: FaceitMatch }): ReactNode {
  const stats = match.stats;
  const map = prettyMapName(stats?.map ?? '') || 'Sin mapa';
  const score = match.score.for !== undefined && match.score.against !== undefined ? `${match.score.for}-${match.score.against}` : '-';
  return (
    <tr className="group h-12 border-b border-border-subtle transition-colors last:border-b-0 hover:bg-surface-3 focus-within:bg-surface-3">
      <td className={CELL}>
        <div className="flex items-center gap-2.5">
          <MapCover map={stats?.map ?? ''} className="h-8 w-11 shrink-0 rounded-sm" />
          <div>
            <p className="font-semibold text-fg-1">{map}</p>
            <p className="text-meta tracking-normal text-fg-3">{match.finished_at ? formatShortDate(match.finished_at) : '-'}</p>
          </div>
        </div>
      </td>
      <td className={CELL}>
        <div className="flex items-center gap-2">
          <span className="min-w-[5ch] text-right font-semibold text-fg-1">{score}</span>
          <FaceitResult result={stats?.result} />
        </div>
      </td>
      <td className={cn(CELL, 'text-right')}>{stats ? `${stats.kills} / ${stats.deaths} / ${stats.assists}` : '-'}</td>
      <td className={cn(CELL, 'text-right', kdTone(stats?.kd_ratio))}>{stats?.kd_ratio === undefined ? '-' : formatDecimal(stats.kd_ratio, 2)}</td>
      <td className={cn(CELL, 'text-right', adrTone(stats?.adr))}>{stats?.adr !== undefined ? Math.round(stats.adr) : '-'}</td>
      <td className={cn(CELL, 'text-right')}>{stats?.headshots_percent !== undefined ? `${Math.round(stats.headshots_percent)} %` : '-'}</td>
      <td className={cn(CELL, 'text-right')}>
        <Button
          asChild
          variant="link"
          size="sm"
          className="min-w-8 justify-end px-0 text-fg-2 group-hover:text-primary group-focus-within:text-primary has-[>svg]:px-0"
        >
          <a href={match.room_url} target="_blank" rel="noreferrer" aria-label={`Abrir sala FACEIT de ${map}`}>
            <span className="hidden @[40rem]/matches:inline">Abrir sala</span>
            <ExternalLink aria-hidden className="size-4 @[40rem]/matches:size-3.5" />
          </a>
        </Button>
      </td>
    </tr>
  );
}

function kdTone(kd: number | undefined): string {
  if (kd === undefined) return '';
  return kd >= 1 ? 'text-success' : 'text-destructive';
}

function adrTone(adr: number | undefined): string {
  return adr !== undefined && adr >= 100 ? 'text-success' : '';
}

function FaceitResult({ result, desktop = false }: { result?: FaceitMatchStats['result']; desktop?: boolean }): ReactNode {
  const { label, tone, dsTone } = RESULTS[result ?? UNKNOWN];
  return <span className={cn(desktop ? 'text-[13px] font-medium' : 'text-body-sm font-medium', desktop ? dsTone : tone)}>{label}</span>;
}

function MobileMatch({ match }: { match: FaceitMatch }): ReactNode {
  const stats = match.stats;
  const map = prettyMapName(stats?.map ?? '') || 'Sin mapa';
  const score = match.score.for !== undefined && match.score.against !== undefined ? `${match.score.for}-${match.score.against}` : '-';
  return (
    <li className="rounded-lg border border-border p-3">
      <div className="flex items-center gap-2.5">
        <MapCover map={stats?.map ?? ''} className="h-9 w-12 shrink-0 rounded-sm" />
        <div className="min-w-0 flex-1">
          <p className="text-body-sm font-semibold text-fg-1">{map}</p>
          <p className="text-meta tracking-normal text-fg-3">{match.finished_at ? formatShortDate(match.finished_at) : '-'}</p>
        </div>
        <FaceitResult result={stats?.result} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 border-y border-border-subtle py-3 text-meta tracking-normal tabular-nums">
        <div>
          <dt className="text-fg-3">K / D / A</dt>
          <dd className="mt-1 text-fg-1">{stats ? `${stats.kills} / ${stats.deaths} / ${stats.assists}` : '-'}</dd>
        </div>
        <div>
          <dt className="text-fg-3">K/D</dt>
          <dd className={cn('mt-1 text-fg-1', kdTone(stats?.kd_ratio))}>{stats?.kd_ratio === undefined ? '-' : formatDecimal(stats.kd_ratio, 2)}</dd>
        </div>
        <div>
          <dt className="text-fg-3">ADR · HS</dt>
          <dd className="mt-1 text-fg-1">
            <span className={adrTone(stats?.adr)}>{stats?.adr !== undefined ? Math.round(stats.adr) : '-'}</span>
            {' · '}
            {stats?.headshots_percent !== undefined ? `${Math.round(stats.headshots_percent)} %` : '-'}
          </dd>
        </div>
      </dl>
      <div className="mt-1 flex items-center justify-between gap-2">
        <span className="text-body-sm font-semibold text-fg-1 tabular-nums">{score}</span>
        <Button asChild variant="link" size="sm" className="px-0 has-[>svg]:px-0">
          <a href={match.room_url} target="_blank" rel="noreferrer" aria-label={`Abrir sala FACEIT de ${map}`}>
            Abrir sala <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </Button>
      </div>
    </li>
  );
}
