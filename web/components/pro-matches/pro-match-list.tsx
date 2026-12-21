'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { CloudOff, Trophy, X } from 'lucide-react';
import { LibraryApiError, isLibraryOffline } from '@/lib/api/library';
import {
  followProTeam,
  groupByDay,
  importProMatch,
  listProMatches,
  parseProQuery,
  proCatalogNotice,
  proQueryAddress,
  refreshedProPage,
  unfollowProTeam,
  type ProMatch,
  type ProMatchMap,
  type ProMatchQuery,
  type ProMatchTeam,
  type ProMatchesPage,
} from '@/lib/api/pro-matches';
import { PRO_MATCHES_POLL_MS, resolveProMatchesPollInterval } from '@/lib/studio-query/poll-cadence';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { DayHeading } from '@/components/matches/series-block';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { EmptyState } from '@/components/records/empty-state';
import { LoadErrorState } from '@/components/records/load-error-state';
import { TableSkeleton } from '@/components/records/table-skeleton';
import { Button } from '@/components/ui/button';
import { ProMatchCard } from './pro-match-card';
import { ProFilters } from './pro-match-filters';
import { BRAND_NAME } from '@/lib/product-name';

/** The address key of the second team of "VS."; the catalog filters one team, so this one narrows the page read. */
const RIVAL_KEY = 'contra';

const IMPORT_ERROR: Record<string, string> = {
  no_pro_map: `El servidor de ${BRAND_NAME} ya no tiene el análisis de este mapa.`,
  pro_map_unreadable: `El servidor de ${BRAND_NAME} envió un análisis de este mapa que Studio no puede leer. Prueba con otro mapa o vuelve a intentarlo cuando se actualice.`,
  pro_map_pending: 'La demo de este mapa ya está en tu biblioteca y se está analizando. Ábrela desde Partidas cuando termine.',
  community_unavailable: `El servidor de ${BRAND_NAME} no responde. Vuelve a intentarlo en un rato.`,
  community_disabled: `Este Studio no se conecta al servidor de ${BRAND_NAME}.`,
};

function importErrorText(error: unknown): string {
  if (error instanceof LibraryApiError && error.code && IMPORT_ERROR[error.code]) return IMPORT_ERROR[error.code] ?? '';
  return 'No se pudo abrir el mapa. Vuelve a intentarlo.';
}

/** Partidas pro: the server's recent HLTV matches, filtered, with a 2D button per map and Seguir equipo. */
export function ProMatchList(): ReactNode {
  const router = useRouter();
  const search = useSearchParams();
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const [query, setQuery] = useState<ProMatchQuery>(() => parseProQuery(search));
  const [rival, setRival] = useState(() => (search.get(RIVAL_KEY) ?? '').trim().slice(0, 20));
  const [importing, setImporting] = useState<string | null>(null);
  const [following, setFollowing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(proQueryAddress(query));
    if (rival !== '' && query.team !== '') params.set(RIVAL_KEY, rival);
    const address = params.toString();
    window.history.replaceState(null, '', address === '' ? window.location.pathname : `${window.location.pathname}?${address}`);
  }, [query, rival]);

  const queryKey = studioQueryKeys.proMatches.page(query);
  const proQuery = useQuery<ProMatchesPage>({
    queryKey,
    queryFn: async () => {
      const next = await listProMatches(query);
      const current = queryClient.getQueryData<ProMatchesPage>(queryKey);
      return refreshedProPage(current ?? null, next);
    },
    placeholderData: keepPreviousData,
    staleTime: (q) => (q.state.data?.status === 'unavailable' ? 0 : PRO_MATCHES_POLL_MS.refreshGapMs),
    refetchOnWindowFocus: true,
    refetchInterval: (q) =>
      resolveProMatchesPollInterval({
        windowActive: activity.windowActive,
        hasError: q.state.error !== null,
      }),
  });

  const change = (patch: Partial<ProMatchQuery>): void => {
    setQuery((q) => ({ ...q, page: 1, ...patch }));
    setError(null);
  };

  async function open(match: ProMatch, map: ProMatchMap): Promise<void> {
    setImporting(`${match.id}/${map.entry}`);
    setError(null);
    try {
      const res = await importProMatch(match.id, map.entry);
      router.push(res.studio_path);
    } catch (err: unknown) {
      setError(importErrorText(err));
      setImporting(null);
    }
  }

  async function toggleFollow(team: { id: number; name: string; followed: boolean }): Promise<void> {
    setFollowing(team.id);
    setError(null);
    try {
      if (team.followed) await unfollowProTeam(team.id);
      else await followProTeam(team.id, team.name);
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.proMatches.all });
    } catch {
      setError(team.followed ? `No se pudo dejar de seguir a ${team.name}.` : `No se pudo seguir a ${team.name}.`);
    } finally {
      setFollowing(null);
    }
  }

  if (proQuery.data === undefined) {
    if (proQuery.isError && isLibraryOffline(proQuery.error)) {
      return (
        <LoadErrorState
          kind="offline"
          title="No se pudieron leer las partidas pro"
          onRetry={() => void proQuery.refetch()}
        />
      );
    }
    if (!proQuery.isError) {
      return <TableSkeleton label="Cargando partidas pro" columns={3} />;
    }
  }
  const page = proQuery.data ?? unavailablePage(query);
  const matches = rival === '' || query.team === '' ? page.matches : page.matches.filter((m) => m.teams.some((team) => String(team.id) === rival));
  const notice = proCatalogNotice(page.status);
  if (notice) {
    return (
      <EmptyState icon={CloudOff} title={notice.title} description={notice.description}
        actions={page.status === 'unavailable' ? <RetryButton onClick={() => void proQuery.refetch()} /> : undefined} />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <ProFilters page={page} query={query} rival={rival} onChange={change} onRivalChange={setRival} />
      {page.follows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body-sm text-fg-2">Sigues a</span>
          {page.follows.map((f) => (
            <Button key={f.team_id} type="button" variant="secondary" size="sm" disabled={following === f.team_id}
              onClick={() => void toggleFollow({ id: f.team_id, name: f.name, followed: true })} aria-label={`Dejar de seguir a ${f.name}`}>
              {f.name}
              <X aria-hidden />
            </Button>
          ))}
        </div>
      ) : null}
      {error ? <p role="alert" className="text-body-sm text-destructive">{error}</p> : null}
      {matches.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No hay partidas pro con estos filtros"
          description={`Mostrando los últimos ${query.days} días. Prueba con un periodo más largo o quita algún filtro; el servidor de ${BRAND_NAME} añade las partidas de HLTV cada día.`}
          actions={
            <>
              {query.days < 90 ? (
                <Button type="button" variant="outline" size="sm" onClick={() => change({ days: 90 })}>
                  Ver últimos 90 días
                </Button>
              ) : null}
              {query.team !== '' || query.map !== '' || query.event !== '' || rival !== '' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setRival('');
                    change({ team: '', map: '', event: '' });
                  }}
                >
                  Quitar filtros
                </Button>
              ) : null}
            </>
          }
        />
      ) : (
        groupByDay(matches).map((group) => (
          <section key={group.day} className="flex flex-col gap-2">
            <DayHeading day={group.day} />
            {group.matches.map((m) => (
              <ProMatchCard key={m.id} match={m} importing={importing} following={following}
                onOpen={(match, map) => void open(match, map)} onToggleFollow={(team: ProMatchTeam) => void toggleFollow(team)} />
            ))}
          </section>
        ))
      )}
      {page.pages > 1 ? (
        <nav aria-label="Páginas" className="flex items-center justify-between gap-3">
          <Button type="button" variant="outline" size="sm" disabled={query.page <= 1} onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}>
            Más recientes
          </Button>
          <span className="text-meta text-fg-3 tabular-nums">Página {page.page} de {page.pages}</span>
          <Button type="button" variant="outline" size="sm" disabled={query.page >= page.pages} onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}>
            Anteriores
          </Button>
        </nav>
      ) : null}
    </div>
  );
}

function RetryButton({ onClick }: { onClick: () => void }): ReactNode {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      Reintentar
    </Button>
  );
}

function unavailablePage(query: ProMatchQuery): ProMatchesPage {
  return { status: 'unavailable', days: query.days, page: 1, pages: 1, total: 0, matches: [], facets: { teams: [], events: [], maps: [] }, follows: [] };
}
