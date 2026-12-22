'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, History } from 'lucide-react';
import { toast } from 'sonner';
import { listLibraryDemos, listLibraryMatches, type LibraryDemo, type LibraryMatch } from '@/lib/api/library';
import { buildHubModel, hubTransitions, sameHubProps, type HubModel } from '@/lib/clips/hub';
import { DRAFTS_HREF, PRODUCE_FORMAT, produceHref, RESULTS_HREF, type ProduceFormat } from '@/lib/clips/routes';
import { isDemoServiceUnavailable } from '@/lib/demo-parse-flow';
import { prettyMapName } from '@/lib/format';
import { contentView, listFailure } from '@/lib/list-read';
import { FLOW_PRODUCE_CTA } from '@/lib/produce/copy';
import { oneRowPerDemo } from '@/lib/produce/demo-rows';
import { demoSearchText, libraryOnlyRows, linkedLibraryRows, matchesDemoQuery, type LibraryDemoRow } from '@/lib/produce/library-rows';
import { useDeleteMatchMutation, useMatches } from '@/lib/studio-query/use-demos';
import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { useStreamJobs } from '@/lib/studio-query/use-streams';
import { useVideos } from '@/lib/studio-query/use-videos';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { DemoCard, madeCount } from '@/components/produce/demo-card';
import { LibraryDemoCard } from '@/components/produce/library-demo-card';
import { LoadErrorPanel, OfflineBanner } from '@/components/produce/workspace-status';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';

const LIST_HINT = {
  short: 'Ya están analizadas en este PC: crea otro Short sin volver a cargarlas.',
  full: 'Ya están analizadas en este PC: prepara otro vídeo sin volver a cargarlas.',
} as const satisfies Record<ProduceFormat, string>;

const FILTER_MIN_DEMOS = 1;

const LIBRARY_QUERY_KEY = ['produce', 'library-demos'] as const;

export type DemoCount = number | 'loading' | 'failed';

type DemoListProps = {
  format: ProduceFormat;
  onCount?: (count: DemoCount) => void;
  addTile?: ReactNode;
};

export function DemoList({ format, onCount, addTile }: DemoListProps): ReactNode {
  const router = useRouter();
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const matchesQuery = useMatches();
  const videosQuery = useVideos();
  const streamsQuery = useStreamJobs();
  const deleteMatchMutation = useDeleteMatchMutation();
  const { data: drafts = [], pruneOrphans } = useRecentDrafts('all');
  const [query, setQuery] = useState('');
  const prevModelRef = useRef<HubModel | null>(null);
  const lastPrunedKeyRef = useRef<string>('');

  const libraryQuery = useQuery<{ demos: LibraryDemo[]; matches: LibraryMatch[] }>({
    queryKey: LIBRARY_QUERY_KEY,
    queryFn: async () => {
      const [demos, matches] = await Promise.all([listLibraryDemos(), listLibraryMatches()]);
      return { demos, matches };
    },
    staleTime: 15_000,
  });

  const model = useMemo(() => {
    if (!matchesQuery.data || !videosQuery.data) return null;
    return buildHubModel(matchesQuery.data, videosQuery.data);
  }, [matchesQuery.data, videosQuery.data]);

  const library = libraryQuery.data ?? null;

  const libraryRows = useMemo<LibraryDemoRow[]>(() => {
    if (!model || !library) return [];
    return libraryOnlyRows({ demos: library.demos, matches: library.matches, rows: model.rows });
  }, [model, library]);

  const linked = useMemo<ReadonlyMap<string, LibraryDemoRow>>(() => {
    if (!model || !library) return new Map();
    return linkedLibraryRows({ demos: library.demos, matches: library.matches, rows: model.rows });
  }, [model, library]);

  useEffect(() => {
    if (matchesQuery.data && streamsQuery.data) {
      const demoIds = matchesQuery.data.map((m) => m.id).sort();
      const streamIds = streamsQuery.data.map((s) => s.id).sort();
      const signature = `${demoIds.join(',')}|${streamIds.join(',')}`;
      if (signature !== lastPrunedKeyRef.current) {
        lastPrunedKeyRef.current = signature;
        pruneOrphans(new Set(demoIds), new Set(streamIds));
      }
    }
  }, [matchesQuery.data, streamsQuery.data, pruneOrphans]);

  const total = model === null ? 0 : oneRowPerDemo(model.rows).length + libraryRows.length;
  const loaded = model !== null && library !== null;
  const errorObj = matchesQuery.error ?? videosQuery.error ?? libraryQuery.error ?? null;
  const demosView = contentView({ shown: total > 0, loaded, failed: errorObj !== null });

  useEffect(() => {
    if (demosView === 'loading' || demosView === 'failed') onCount?.(demosView);
    else onCount?.(total);
  }, [demosView, total, onCount]);

  useEffect(() => {
    if (!model) return;
    const prev = prevModelRef.current;
    if (prev !== null && !sameHubProps(prev, model)) {
      for (const row of hubTransitions(prev, model).parsed) {
        toast('Demo analizada', {
          description: row.match.player
            ? `${prettyMapName(row.match.map)} · Jugador: ${row.match.player}`
            : prettyMapName(row.match.map),
          action: {
            label: FLOW_PRODUCE_CTA[format].first,
            onClick: () => router.push(produceHref(row.match.id, format)),
          },
        });
      }
    }
    prevModelRef.current = model;
  }, [model, format, router]);

  const { refetch: refetchMatches } = matchesQuery;
  const { refetch: refetchVideos } = videosQuery;
  const refreshAll = useCallback(() => {
    void activity.refresh();
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
  }, [activity, queryClient]);

  const retry = useCallback(() => {
    refreshAll();
    void Promise.all([refetchMatches(), refetchVideos()]);
  }, [refreshAll, refetchMatches, refetchVideos]);

  const onTitleSaved = useCallback(
    (saved: LibraryDemo) => {
      queryClient.setQueryData<{ demos: LibraryDemo[]; matches: LibraryMatch[] }>(LIBRARY_QUERY_KEY, (old) => {
        if (!old) return old;
        return {
          ...old,
          demos: old.demos.map((entry) => (entry.id === saved.id ? saved : entry)),
        };
      });
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
    },
    [queryClient],
  );

  const relevantDrafts = useMemo(() => {
    return drafts.filter((draft) =>
      format === PRODUCE_FORMAT.short
        ? draft.kind === 'short'
        : draft.kind === 'full-demo' || draft.kind === 'summary',
    );
  }, [drafts, format]);

  const draftById = useMemo(() => new Map(relevantDrafts.toReversed().map((d) => [d.id, d])), [relevantDrafts]);

  const offline = errorObj ? isDemoServiceUnavailable(errorObj) : null;
  const banner = offline === null ? null : <OfflineBanner offline={offline} onRetry={retry} />;

  if (demosView === 'failed') {
    return <LoadErrorPanel kind={listFailure(errorObj)} title="No se pudieron leer tus demos" onRetry={retry} />;
  }
  if (!model || demosView === 'loading' || (demosView === 'empty' && relevantDrafts.length === 0)) return null;

  const rows = oneRowPerDemo(model.rows);
  const anyMade = rows.some((row) => madeCount(row, format) > 0);
  const filtering = total > FILTER_MIN_DEMOS && query.trim() !== '';
  const cardText = (row: (typeof rows)[number]): string => {
    const entry = linked.get(row.match.id);
    return demoSearchText({
      map: row.match.map,
      player: row.match.player,
      title: entry?.demo.title,
      library: entry?.match,
    });
  };
  const shownRows = filtering ? rows.filter((row) => matchesDemoQuery(cardText(row), query)) : rows;
  const shownLibrary = filtering
    ? libraryRows.filter((row) =>
        matchesDemoQuery(demoSearchText({ map: row.match.map, title: row.demo.title, library: row.match }), query),
      )
    : libraryRows;
  const noMatch = filtering && shownRows.length + shownLibrary.length === 0;

  return (
    <section aria-labelledby="demo-list-title" className="flex flex-col gap-3.5">
      <SectionHeader
        title="Demos en este PC"
        titleId="demo-list-title"
        description={LIST_HINT[format]}
        count={total}
        actions={
          anyMade ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={RESULTS_HREF}>
                Ver Mis vídeos
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          ) : undefined
        }
      />

      {banner}

      {relevantDrafts.length > 0 ? (
        <Surface level="z2" radius="card" className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-(--sp-ink-2)">
            <History aria-hidden className="size-3.5 text-(--sp-brand-pulse)" />
            <span>
              Tienes {relevantDrafts.length}{' '}
              {relevantDrafts.length === 1 ? 'borrador pendiente' : 'borradores pendientes'} en este flujo
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {relevantDrafts.slice(0, 3).map((draft) => {
              const row = model.rows.find((item) => item.match.id === draft.id);
              const label = row ? [prettyMapName(row.match.map), row.match.player].filter(Boolean).join(' · ') : 'Continuar';
              let draftLabel = 'Demo';
              if (draft.kind === 'summary') draftLabel = 'Resumen';
              else if (draft.batchSize !== undefined) draftLabel = draft.batchSize ? 'Lote · ' + draft.batchSize : 'Lote';
              else if (format === 'short') draftLabel = 'Short';
              return (
                <Button key={draft.storageKey} asChild variant="secondary" size="sm">
                  <Link href={draft.href}>
                    <Badge tone="brand" dot size="sm">
                      {draftLabel}
                    </Badge>
                    <span className="max-w-40 truncate" title={draft.name || label}>{draft.name || label}</span>
                  </Link>
                </Button>
              );
            })}
            {relevantDrafts.length > 3 ? (
              <Button asChild size="sm" variant="ghost">
                <Link href={DRAFTS_HREF}>Ver todos</Link>
              </Button>
            ) : null}
          </div>
        </Surface>
      ) : null}

      {total > FILTER_MIN_DEMOS ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Input
            type="search"
            aria-label="Filtrar demos"
            placeholder="Mapa, jugador, equipo, fecha u origen"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="max-w-sm"
          />
          {filtering ? (
            <span role="status" className="text-xs text-(--sp-ink-3)">
              {noMatch ? 'Ninguna demo coincide' : `${shownRows.length + shownLibrary.length} de ${total}`}
            </span>
          ) : null}
        </div>
      ) : null}

      <div
        className="grid grid-cols-[repeat(auto-fill,minmax(16.5rem,1fr))] gap-3.5"
        aria-busy={offline !== null || undefined}
      >
        {addTile}
        {shownRows.map((row) => (
          <DemoCard
            key={row.match.id}
            row={row}
            format={format}
            library={linked.get(row.match.id)}
            draft={draftById.get(row.match.id)}
            onChange={refreshAll}
            onTitleSaved={onTitleSaved}
            onDelete={() => deleteJobs(row.jobIds, deleteMatchMutation.mutateAsync, refreshAll)}
          />
        ))}
        {shownLibrary.map((row) => (
          <LibraryDemoCard key={row.demo.id} row={row} format={format} onTitleSaved={onTitleSaved} />
        ))}
      </div>
    </section>
  );
}

async function deleteJobs(
  jobIds: readonly string[],
  deleteMatch: (jobId: string) => Promise<void>,
  onChange: () => void,
): Promise<void> {
  const results = await Promise.allSettled(jobIds.map((jobId) => deleteMatch(jobId)));
  const failed = results.find((result) => result.status === 'rejected');
  if (failed === undefined) return;
  if (results.some((result) => result.status === 'fulfilled')) onChange();
  throw failed.reason;
}
