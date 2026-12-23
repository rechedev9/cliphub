'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { listLibraryDemos, listLibraryMatches, type LibraryDemo, type LibraryMatch } from '@/lib/api/library';
import { buildHubModel, hubTransitions, sameHubProps, type HubModel } from '@/lib/clips/hub';
import { produceHref, type ProduceFormat } from '@/lib/clips/routes';
import { isDemoServiceUnavailable } from '@/lib/demo-parse-flow';
import { prettyMapName } from '@/lib/format';
import { contentView, listFailure } from '@/lib/list-read';
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import { FLOW_PRODUCE_CTA } from '@/lib/produce/copy';
import { oneRowPerDemo } from '@/lib/produce/demo-rows';
import { demoSearchText, libraryOnlyRows, linkedLibraryRows, matchesDemoQuery, type LibraryDemoRow } from '@/lib/produce/library-rows';
import { draftsByRow, tilesThatFit, tileWindow } from '@/lib/produce/match-tiles';
import { foldSeriesRows } from '@/lib/produce/series-tiles';
import { useDeleteMatchMutation, useMatches } from '@/lib/studio-query/use-demos';
import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { useStreamJobs } from '@/lib/studio-query/use-streams';
import { useVideos } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { useDemoIntake } from '@/hooks/use-demo-intake';
import { useWindowFileDrop } from '@/hooks/use-window-file-drop';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { CreationLayout } from '@/components/ds/creation-layout';
import { Input } from '@/components/ds/input';
import { AddMatchDialog, IMPORT_PANEL, ImportWays, SourceHelp, type ImportPanel } from '@/components/produce/add-match';
import { LibraryTile, MatchTile } from '@/components/produce/match-tile';
import { SeriesTile } from '@/components/produce/series-tile';
import { LoadErrorPanel, OfflineBanner } from '@/components/produce/workspace-status';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';

const LIBRARY_QUERY_KEY = ['produce', 'library-demos'] as const;
const BOTTOM_GAP = 24;
const SKELETON_TILES = 6;
const GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))] gap-3.5';

type Library = { demos: LibraryDemo[]; matches: LibraryMatch[] };

function useTileSlots(): { ref: (node: HTMLElement | null) => void; slots: number } {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [slots, setSlots] = useState(SKELETON_TILES);
  useLayoutEffect(() => {
    if (node === null) return;
    const measure = (): void => {
      const top = node.getBoundingClientRect().top + window.scrollY;
      setSlots(tilesThatFit({ width: node.clientWidth, height: window.innerHeight - top - BOTTOM_GAP }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [node]);
  return { ref: setNode, slots };
}

export function MatchPicker({
  format,
  error,
  warningBanner,
  onFiles,
}: {
  format: ProduceFormat;
  error: string | null;
  warningBanner: ReactNode;
  onFiles: (files: File[]) => void;
}): ReactNode {
  const router = useRouter();
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const matchesQuery = useMatches();
  const videosQuery = useVideos();
  const streamsQuery = useStreamJobs();
  const { mutateAsync: deleteMatch } = useDeleteMatchMutation();
  const { data: drafts = [], pruneOrphans } = useRecentDrafts('all');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState<ImportPanel | null>(null);
  const { ref: gridRef, slots } = useTileSlots();
  const prevModelRef = useRef<HubModel | null>(null);
  const lastPrunedKeyRef = useRef('');

  const addFiles = useCallback(
    (files: File[]) => {
      setPanel(null);
      onFiles(files);
    },
    [onFiles],
  );
  const intake = useDemoIntake({ onFiles: addFiles });
  const dragging = useWindowFileDrop(intake.accept);
  const failure = intake.error ?? error;

  const libraryQuery = useQuery<Library>({
    queryKey: LIBRARY_QUERY_KEY,
    queryFn: async () => {
      const [demos, matches] = await Promise.all([listLibraryDemos(), listLibraryMatches()]);
      return { demos, matches };
    },
    staleTime: 15_000,
  });
  const library = libraryQuery.data ?? null;

  const model = useMemo(() => {
    if (!matchesQuery.data || !videosQuery.data) return null;
    return buildHubModel(matchesQuery.data, videosQuery.data);
  }, [matchesQuery.data, videosQuery.data]);

  const libraryRows = useMemo<LibraryDemoRow[]>(() => {
    if (!model || !library) return [];
    return libraryOnlyRows({ demos: library.demos, matches: library.matches, rows: model.rows });
  }, [model, library]);

  const linked = useMemo<ReadonlyMap<string, LibraryDemoRow>>(() => {
    if (!model || !library) return new Map();
    return linkedLibraryRows({ demos: library.demos, matches: library.matches, rows: model.rows });
  }, [model, library]);

  useEffect(() => {
    if (!matchesQuery.data || !streamsQuery.data) return;
    const demoIds = matchesQuery.data.map((m) => m.id).sort();
    const streamIds = streamsQuery.data.map((s) => s.id).sort();
    const signature = `${demoIds.join(',')}|${streamIds.join(',')}`;
    if (signature === lastPrunedKeyRef.current) return;
    lastPrunedKeyRef.current = signature;
    pruneOrphans(new Set(demoIds), new Set(streamIds));
  }, [matchesQuery.data, streamsQuery.data, pruneOrphans]);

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

  const refreshAll = useCallback(() => {
    void activity.refresh();
    void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
  }, [activity, queryClient]);

  const { refetch: refetchMatches } = matchesQuery;
  const { refetch: refetchVideos } = videosQuery;
  const retry = useCallback(() => {
    refreshAll();
    void Promise.all([refetchMatches(), refetchVideos()]);
  }, [refreshAll, refetchMatches, refetchVideos]);

  const onTitleSaved = useCallback(
    (saved: LibraryDemo) => {
      queryClient.setQueryData<Library>(LIBRARY_QUERY_KEY, (old) =>
        old ? { ...old, demos: old.demos.map((entry) => (entry.id === saved.id ? saved : entry)) } : old,
      );
      void queryClient.invalidateQueries({ queryKey: LIBRARY_QUERY_KEY });
    },
    [queryClient],
  );

  const rows = useMemo(() => (model ? oneRowPerDemo(model.rows) : []), [model]);
  const rowDrafts = useMemo(() => {
    const own = drafts.filter((draft) =>
      format === 'short' ? draft.kind === 'short' : draft.kind === 'full-demo' || draft.kind === 'summary',
    );
    return draftsByRow(rows, own);
  }, [rows, drafts, format]);

  const entries = useMemo(() => foldSeriesRows(rows), [rows]);
  const total = entries.length + libraryRows.length;
  const loadError = matchesQuery.error ?? videosQuery.error ?? libraryQuery.error ?? null;
  const offline = loadError ? isDemoServiceUnavailable(loadError) : false;
  const view = contentView({ shown: total > 0, loaded: model !== null && library !== null, failed: loadError !== null });
  const empty = view === 'empty';
  const { overflow } = tileWindow({ total, slots, expanded });

  const drafted = (entry: (typeof entries)[number]) => Number(entry.rows.some((row) => rowDrafts.has(row.jobIds[0] ?? '')));
  const sorted = [...entries].sort((a, b) => drafted(b) - drafted(a));
  const items = [
    ...sorted.map(({ seriesId, rows: group }) => ({
      key: seriesId ?? group[0].match.id,
      seriesId,
      group,
      row: group[0],
      library: linked.get(group[0].match.id),
      libraryOnly: null,
    })),
    ...libraryRows.map((entry) => ({ key: entry.demo.id, seriesId: null, group: null, row: null, library: entry, libraryOnly: entry })),
  ];
  const searching = overflow && query.trim() !== '';
  const found = searching
    ? items.filter((item) =>
        matchesDemoQuery(
          demoSearchText({
            map: item.group?.map((row) => row.match.map).join(' ') ?? item.libraryOnly?.match.map ?? '',
            player: item.row?.match.player,
            title: item.library?.demo.title,
            library: item.library?.match,
          }),
          query,
        ),
      )
    : items;
  const visible = searching ? found : found.slice(0, tileWindow({ total, slots, expanded }).shown);

  const renderTile = (item: (typeof items)[number]): ReactNode => {
    if (item.row === null) {
      return <LibraryTile key={item.key} row={item.libraryOnly} format={format} onTitleSaved={onTitleSaved} />;
    }
    if (item.seriesId !== null) {
      return (
        <SeriesTile
          key={item.key}
          seriesId={item.seriesId}
          rows={item.group}
          format={format}
          onDelete={() => deleteJobs(item.group.flatMap((row) => row.jobIds), deleteMatch, refreshAll)}
        />
      );
    }
    return (
      <MatchTile
        key={item.key}
        row={item.row}
        format={format}
        library={item.library}
        drafts={rowDrafts.get(item.row.jobIds[0] ?? '') ?? []}
        onTitleSaved={onTitleSaved}
        onDelete={() => deleteJobs(item.row.jobIds, deleteMatch, refreshAll)}
      />
    );
  };

  let title = '¿Qué partida?';
  let help = 'Pulsa una partida o suelta aquí una demo.';
  if (empty) {
    title = 'Trae tu primera partida';
    help = 'Elige cómo traerla: la demo se analiza en este PC.';
  }

  let body: ReactNode;
  if (view === 'failed') {
    body = (
      <LoadErrorPanel
        kind={listFailure(loadError)}
        title="No se pudieron leer tus demos"
        onRetry={retry}
        actions={
          <Button type="button" variant="secondary" size="sm" onClick={() => setPanel(IMPORT_PANEL.ways)}>
            Añadir partida
          </Button>
        }
      />
    );
  } else if (view === 'loading') {
    body = (
      <div role="status" aria-label="Comprobando demos locales…" className={GRID_CLASS}>
        {Array.from({ length: SKELETON_TILES }, (_, index) => (
          <div key={index} className="h-48 animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
        ))}
      </div>
    );
  } else if (empty) {
    body = (
      <div className="flex flex-col gap-4">
        <ImportWays extracting={intake.extracting} onFiles={intake.accept} onPanel={setPanel} />
        <SourceHelp extracting={intake.extracting} onFiles={intake.accept} onPanel={setPanel} />
      </div>
    );
  } else {
    body = (
      <ul className={GRID_CLASS}>
        {visible.map((item) => renderTile(item))}
        <li className="h-48">
          <button
            type="button"
            onClick={() => setPanel(IMPORT_PANEL.ways)}
            className={cn(
              'flex size-full flex-col items-center justify-center gap-2 rounded-[var(--sp-radius-card)] bg-(--sp-cta-bg) text-(--sp-cta-fg) hover:bg-(--sp-cta-bg)/90',
              DS_FOCUS_RING,
            )}
          >
            <Plus aria-hidden className="size-9" />
            <span className="text-[16px] font-semibold">{intake.extracting ? 'Extrayendo archivo…' : 'Añadir partida'}</span>
          </button>
        </li>
      </ul>
    );
  }

  return (
    <CreationLayout wide stepper={<WorkspaceStepper flow={format === 'short' ? CREATE_FLOW.short : CREATE_FLOW.full} step={0} />}>
      {warningBanner}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">{title}</h1>
          <p className="text-[13px] text-(--sp-ink-2)">{help}</p>
        </div>
        {overflow ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="search"
              aria-label="Buscar partida"
              placeholder="Mapa, jugador, equipo o fecha"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="w-64"
            />
            {searching ? (
              <span role="status" className="text-xs text-(--sp-ink-3)">
                {found.length === 0 ? 'Ninguna partida coincide' : `${found.length} de ${total}`}
              </span>
            ) : (
              <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Ver menos' : `Ver las ${total} partidas`}
              </Button>
            )}
          </div>
        ) : null}
      </header>

      {failure ? (
        <p
          role="alert"
          className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3.5 py-2.5 text-xs text-(--sp-danger)"
        >
          {failure}
        </p>
      ) : null}
      {view !== 'failed' && loadError ? <OfflineBanner offline={offline} onRetry={retry} /> : null}

      <div ref={gridRef}>{body}</div>

      <AddMatchDialog
        format={format}
        panel={panel}
        extracting={intake.extracting}
        error={failure}
        onPanel={setPanel}
        onFiles={intake.accept}
      />

      {dragging ? (
        <div className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-black/75 p-6">
          <p className="flex flex-col items-center gap-3 rounded-[var(--sp-radius-modal)] border-2 border-dashed border-white/60 px-12 py-10 text-[18px] font-semibold text-white">
            <FileUp aria-hidden className="size-10" />
            Suelta para añadir la partida
          </p>
        </div>
      ) : null}
    </CreationLayout>
  );
}

async function deleteJobs(
  jobIds: readonly string[],
  deleteMatch: (jobId: string) => Promise<void>,
  onChange: () => void,
): Promise<void> {
  const results = await Promise.allSettled(jobIds.map((jobId) => deleteMatch(jobId)));
  if (results.some((result) => result.status === 'fulfilled')) onChange();
  const failed = results.find((result) => result.status === 'rejected');
  if (failed !== undefined) throw failed.reason;
}
