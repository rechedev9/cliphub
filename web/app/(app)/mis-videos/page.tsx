'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, Clapperboard, Film, PlugZap, Plus, RefreshCw, Smartphone } from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import { toast } from 'sonner';
import { streamPlaybackItem } from '@/lib/api/playback';
import type { StreamJob } from '@/lib/api/streams';
import {
  HUB_ROW_STAGE,
  OUTPUT_STATE,
  buildHubModel,
  hubTransitions,
  type HubModel,
} from '@/lib/clips/hub';
import { librarySummary, outputStateCount, streamActivity } from '@/lib/clips/results';
import {
  DRAFTS_QUERY,
  LONG_VIDEOS_HREF,
  ORPHAN_MATCH_SEGMENT,
  RESULTS_HREF,
  SHORTS_HREF,
  STREAMS_HREF,
  VISOR_QUERY,
  publishHref,
  visorHref,
} from '@/lib/clips/routes';
import {
  EVERY_SHORT,
  buildVisorQueue,
  findVisorEntry,
  sameVisorEntries,
  visorEntryId,
  type VisorEntry,
  type VisorFilter,
} from '@/lib/clips/visor-queue';
import { isDemoServiceUnavailable } from '@/lib/demo-parse-flow';
import { prettyMapName } from '@/lib/format';
import { contentView, listFailure } from '@/lib/list-read';
import { BRAND_NAME } from '@/lib/product-name';
import { draftCards } from '@/lib/studio-query/draft-cards';
import { useRecentDrafts } from '@/lib/studio-query/use-drafts';
import { useMatches } from '@/lib/studio-query/use-demos';
import { useStreamJobs } from '@/lib/studio-query/use-streams';
import { useVideos } from '@/lib/studio-query/use-videos';
import { currentEdition } from '@/lib/edition-routes';
import { cn } from '@/lib/utils';
import { DraftShelf } from '@/components/clips-hub/draft-shelf';
import { ClipsLens } from '@/components/clips-hub/clips-lens';
import { CompileVideosDialog, compileCandidatesFromVideos } from '@/components/videos/compile-videos-dialog';
import { useLoteShorts } from '@/components/clips-hub/use-lote-shorts';
import { useWebMCPLibrary } from '@/components/clips-hub/use-webmcp-library';
import { Visor } from '@/components/clips-hub/visor';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { HubLayout } from '@/components/ds/hub-layout';
import { Surface } from '@/components/ds/surface';
import { LoadErrorPanel } from '@/components/produce/workspace-status';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';

const PAGE_TITLE = 'Mis vídeos';
const PAGE_DESCRIPTION = 'Retoma un borrador o revisa tus vídeos en curso y terminados.';
const VISOR_FALLBACK_TOAST_ID = 'visor-fallback';

const NEW_VIDEO_OPTIONS = [
  { label: 'Short', detail: 'Vertical 9:16 desde demo', href: SHORTS_HREF },
  { label: 'Demo completa', detail: 'Horizontal 16:9 o resumen', href: LONG_VIDEOS_HREF },
  { label: 'Clips de stream', detail: 'Twitch, YouTube, Kick o MP4', href: STREAMS_HREF },
] as const;

function parsingDemoCount(model: HubModel): number {
  return model.rows.filter((row) => row.stage === HUB_ROW_STAGE.parsing).length;
}

function streamLibraryCount(streams: readonly StreamJob[]): number {
  return streams.reduce(
    (count, job) =>
      count + (job.rendered_outputs ?? []).filter((output) => streamPlaybackItem(job, output) !== null).length,
    0,
  );
}

export default function ResultsPage(): ReactNode {
  return (
    <Suspense fallback={<ResultsSkeleton />}>
      <ResultsView />
    </Suspense>
  );
}

function ResultsView(): ReactNode {
  const router = useRouter();
  const search = useSearchParams();
  const visorId = search.get(VISOR_QUERY);
  const expandedDrafts = search.get(DRAFTS_QUERY) === '1';
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const [filter, setFilter] = useState<VisorFilter>(EVERY_SHORT);
  const [compileOpen, setCompileOpen] = useState(false);
  const [listOrigin, setListOrigin] = useState<VisorFilter | null>(null);
  const [seenVisorId, setSeenVisorId] = useState(visorId);
  const [visorShown, setVisorShown] = useState<readonly VisorEntry[]>([]);
  if (seenVisorId !== visorId) {
    setSeenVisorId(visorId);
    if (visorId === null) setListOrigin(null);
  }

  const matchesQuery = useMatches();
  const videosQuery = useVideos();
  const streamsQuery = useStreamJobs();
  const activity = useStudioActivity();
  const draftsQuery = useRecentDrafts('all');
  const drafts = useMemo(
    () => draftCards({ drafts: draftsQuery.data ?? [], matches: matchesQuery.data, streams: streamsQuery.data }),
    [draftsQuery.data, matchesQuery.data, streamsQuery.data],
  );
  const draftShelf = <DraftShelf items={drafts} expanded={expandedDrafts} />;

  const matches = matchesQuery.data;
  const videos = videosQuery.data;
  const streams = useMemo(() => streamsQuery.data ?? [], [streamsQuery.data]);

  const model = useMemo(() => {
    if (matches === undefined && videos === undefined) return null;
    return buildHubModel(matches ?? [], videos ?? []);
  }, [matches, videos]);

  const prevModelRef = useRef<HubModel | null>(null);
  const visorEntriesRef = useRef<readonly VisorEntry[]>([]);
  useEffect(() => {
    visorEntriesRef.current = visorShown;
  }, [visorShown]);

  const openVisorOn = useCallback((entryId: string, origin: VisorFilter) => {
    if (new URLSearchParams(window.location.search).has(VISOR_QUERY)) {
      const kept = findVisorEntry(visorEntriesRef.current, entryId);
      if (kept === undefined) setListOrigin((was) => (was === null ? null : origin));
      window.history.replaceState(null, '', visorHref(kept?.id ?? entryId));
      return;
    }
    setListOrigin(origin);
    window.history.pushState(null, '', visorHref(entryId));
  }, []);

  useEffect(() => {
    if (model === null) return;
    const prev = prevModelRef.current;
    prevModelRef.current = model;
    if (prev === null) return;
    for (const clip of hubTransitions(prev, model).ready) {
      const entryId = visorEntryId(clip);
      toast(`${clip.title} listo`, {
        description: `${prettyMapName(clip.video.map)} · Revisa el vídeo y descárgalo`,
        action: {
          label: 'Abrir',
          onClick: () => {
            if (entryId !== null) openVisorOn(entryId, EVERY_SHORT);
            else router.push(publishHref(clip.match?.id ?? ORPHAN_MATCH_SEGMENT, clip.id));
          },
        },
      });
    }
  }, [model, openVisorOn, router]);

  const { lotes, retry: retryLotes } = useLoteShorts(model?.clips ?? null);

  const onChange = useCallback(() => {
    retryLotes();
    void Promise.all([
      activity.refresh(),
      matchesQuery.refetch(),
      videosQuery.refetch(),
      streamsQuery.refetch(),
    ]);
  }, [activity, matchesQuery, retryLotes, streamsQuery, videosQuery]);

  const queryError = matchesQuery.error ?? videosQuery.error ?? streamsQuery.error ?? activity.error;
  const hasLoadError =
    matchesQuery.isError || videosQuery.isError || streamsQuery.isError || activity.isOffline;
  const offline = activity.isOffline || (queryError !== null && isDemoServiceUnavailable(queryError));

  useWebMCPLibrary({ model, failed: hasLoadError });

  const moveVisor = useCallback((entryId: string) => {
    window.history.replaceState(null, '', visorHref(entryId));
  }, []);

  const closingRef = useRef(false);
  useEffect(() => {
    if (visorId === null) closingRef.current = false;
  }, [visorId]);

  const closeVisor = useCallback(() => {
    if (listOrigin === null) {
      window.history.replaceState(null, '', RESULTS_HREF);
      return;
    }
    if (closingRef.current) return;
    closingRef.current = true;
    window.history.back();
  }, [listOrigin]);

  const visorQueue =
    model === null || visorId === null
      ? null
      : buildVisorQueue({
          clips: model.clips,
          streams,
          filter: listOrigin,
          requestedId: visorId,
          shown: visorShown,
          lotes,
        });
  const visorEntries = visorQueue?.entries ?? [];
  if (mounted && !sameVisorEntries(visorEntries, visorShown)) setVisorShown(visorEntries);
  const settled = visorQueue !== null && !hasLoadError;
  const startId = settled ? visorQueue.start?.id ?? null : null;
  const fellBack = settled && visorQueue.fellBack;
  const nothingToShow = settled && visorQueue.start === null && !visorQueue.pending;

  useEffect(() => {
    if (startId === null || startId === visorId) return;
    if (fellBack) {
      toast('No encontramos ese Short', {
        id: VISOR_FALLBACK_TOAST_ID,
        description: 'Te mostramos el primero de la lista.',
      });
    }
    window.history.replaceState(null, '', visorHref(startId));
  }, [startId, visorId, fellBack]);

  useEffect(() => {
    if (nothingToShow) closeVisor();
  }, [nothingToShow, closeVisor]);

  const errorBanner = hasLoadError ? (
    <ErrorBanner offline={offline} onRetry={onChange} />
  ) : null;

  const streamWork = streamActivity(streams);
  const streamOutputs = streamLibraryCount(streams);
  const unread = matches === undefined || videos === undefined || streamsQuery.data === undefined;
  const view = contentView({
    shown: (model?.clips.length ?? 0) + streamOutputs + streamWork.length > 0,
    loaded: !unread,
    failed: hasLoadError,
  });

  if (!mounted || view === 'loading' || (model === null && !hasLoadError)) {
    return <ResultsSkeleton />;
  }

  if (view === 'failed' || model === null) {
    return (
      <HubLayout title={PAGE_TITLE} description={PAGE_DESCRIPTION} actions={<NewVideoMenu />}>
        <div className="flex flex-col gap-5">
          <LoadErrorPanel
            kind={queryError === null ? 'offline' : listFailure(queryError)}
            title="No se pudieron leer tus vídeos"
            onRetry={onChange}
          />
          {draftShelf}
        </div>
      </HubLayout>
    );
  }

  const analysing = parsingDemoCount(model);
  const readyCount = outputStateCount(model, OUTPUT_STATE.ready) + streamOutputs;
  const activeTotal =
    outputStateCount(model, OUTPUT_STATE.rec) +
    outputStateCount(model, OUTPUT_STATE.render) +
    outputStateCount(model, OUTPUT_STATE.queue) +
    streamWork.length;

  const summary = librarySummary({
    ready: readyCount,
    recording: outputStateCount(model, OUTPUT_STATE.rec),
    working: outputStateCount(model, OUTPUT_STATE.render),
    queued: outputStateCount(model, OUTPUT_STATE.queue),
    failed: outputStateCount(model, OUTPUT_STATE.failed),
    analysing,
    streamsDownloading: streamWork.filter((item) => item.stage === 'download').length,
    streamsExporting: streamWork.filter((item) => item.stage === 'export').length,
  });

  const activeMeta =
    activeTotal > 0 ? (
      <Badge tone="brand" dot pulse mono>
        {activeTotal} en curso
      </Badge>
    ) : undefined;

  if (view === 'empty') {
    return (
      <HubLayout
        title={PAGE_TITLE}
        description={<span role={analysing > 0 ? 'status' : undefined}>{analysing > 0 ? summary : PAGE_DESCRIPTION}</span>}
        meta={activeMeta}
        actions={<NewVideoMenu variant={drafts.length === 0 && !draftsQuery.isLoading ? 'secondary' : 'primary'} />}
      >
        <div className="flex flex-col gap-5">
          {draftShelf}
          {drafts.length === 0 && !draftsQuery.isLoading ? (
            <EmptyState
              icon={<Film aria-hidden />}
              title="Aún no hay vídeos"
              description="Los Shorts, demos completas y clips de stream que crees aparecerán aquí, ordenados por fecha."
              action={
                <Button asChild variant="primary">
                  <Link href={SHORTS_HREF}>Crear Short</Link>
                </Button>
              }
              secondaryAction={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button asChild variant="secondary">
                    <Link href={LONG_VIDEOS_HREF}>Demo completa</Link>
                  </Button>
                  <Button asChild variant="secondary">
                    <Link href={STREAMS_HREF}>Clips de stream</Link>
                  </Button>
                </div>
              }
            />
          ) : null}
        </div>
      </HubLayout>
    );
  }

  const listQueue = buildVisorQueue({ clips: model.clips, streams, filter, requestedId: null, lotes });
  const openVisor = (entryId: string): void => openVisorOn(entryId, filter);
  const compileCandidates = compileCandidatesFromVideos(videos ?? []);

  return (
    <HubLayout
      title={PAGE_TITLE}
      description={<span role="status">{summary}</span>}
      meta={activeMeta}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {currentEdition() === 'desktop' && compileCandidates.length >= 2 ? (
            <Button type="button" variant="secondary" onClick={() => setCompileOpen(true)}>
              <Clapperboard aria-hidden />
              Unir vídeos
            </Button>
          ) : null}
          {listQueue.start === null ? null : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (listQueue.start !== null) openVisor(listQueue.start.id);
              }}
            >
              <Smartphone aria-hidden />
              Ver como en el móvil
            </Button>
          )}
          <NewVideoMenu />
        </div>
      }
    >
      <div className="flex flex-col gap-5" aria-busy={hasLoadError || undefined}>
        {errorBanner}
        {draftShelf}
        <ClipsLens
          clips={model.clips}
          streams={streams}
          filter={filter}
          partial={unread && hasLoadError}
          onFilterChange={setFilter}
          onChange={onChange}
          onOpenVisor={openVisor}
        />
      </div>
      {visorQueue === null || visorQueue.start === null ? null : (
        <Visor
          entries={visorQueue.entries}
          currentId={visorQueue.start.id}
          onMove={moveVisor}
          onClose={closeVisor}
          onChange={onChange}
        />
      )}
      {currentEdition() === 'desktop' && compileCandidates.length >= 2 ? (
        <CompileVideosDialog open={compileOpen} onOpenChange={setCompileOpen} candidates={compileCandidates} />
      ) : null}
    </HubLayout>
  );
}

function NewVideoMenu({ variant = 'primary' }: { variant?: 'primary' | 'secondary' }): ReactNode {
  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        <Button type="button" variant={variant}>
          <Plus aria-hidden />
          Nuevo vídeo
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="end"
          sideOffset={6}
          className="z-50 min-w-56 overflow-hidden rounded-[var(--sp-radius-modal)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) p-1 text-(--sp-ink-1) shadow-(--sp-rim-light)"
        >
          {NEW_VIDEO_OPTIONS.map((option) => (
            <DropdownMenuPrimitive.Item
              key={option.href}
              asChild
              className="flex cursor-pointer flex-col gap-0.5 rounded-[var(--sp-radius-control)] px-3 py-2 outline-none transition-colors hover:bg-white/10 focus:bg-white/10"
            >
              <Link href={option.href}>
                <span className="text-[13px] font-medium text-(--sp-ink-1)">{option.label}</span>
                <span className="text-xs text-(--sp-ink-3)">{option.detail}</span>
              </Link>
            </DropdownMenuPrimitive.Item>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

function ErrorBanner({ offline, onRetry }: { offline: boolean; onRetry: () => void }): ReactNode {
  return (
    <Surface
      level="z2"
      role="alert"
      className={cn(
        'flex flex-wrap items-center gap-3 px-4 py-3',
        offline ? 'border-(--sp-danger)/45' : 'border-(--sp-warning)/45',
      )}
    >
      <Badge tone={offline ? 'danger' : 'warning'} dot>
        <PlugZap aria-hidden className="size-3.5" />
        {offline ? `${BRAND_NAME} perdió la conexión interna` : 'Actualización pendiente'}
      </Badge>
      <p className="min-w-0 flex-1 text-[13px] text-(--sp-ink-2)">
        {offline
          ? 'Cierra y vuelve a abrir la aplicación; la lista sigue tal cual estaba.'
          : 'La última actualización falló. Lo que ves puede estar desactualizado.'}
      </p>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        <RefreshCw aria-hidden />
        Reintentar ahora
      </Button>
    </Surface>
  );
}

function ResultsSkeleton(): ReactNode {
  return (
    <div role="status" aria-label="Cargando tus vídeos" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="h-7 w-44 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
        <div className="h-4 w-72 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-4">
        {Array.from({ length: 3 }).map((_, index) => (
          <div
            key={index}
            className="h-[22rem] w-full animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)"
          />
        ))}
      </div>
    </div>
  );
}
