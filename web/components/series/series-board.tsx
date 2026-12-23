'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clapperboard, Layers } from 'lucide-react';
import { api } from '@/lib/api';
import { parseFailureReason } from '@/lib/api/failure-reason';
import { aggregateGroupedSeriesRoster } from '@/lib/api/series-roster';
import { SERVICE_UNAVAILABLE_CODE, type DemoPlayer, type SeriesDemo, type Video } from '@/lib/api/types';
import { outputType } from '@/lib/clips/hub';
import { flowHref, PRODUCE_FORMAT, produceHref, type ProduceFormat } from '@/lib/clips/routes';
import { demoParseError, demoScanError, demoSeriesParseError } from '@/lib/demo-parse-flow';
import { currentEdition } from '@/lib/edition-routes';
import { isSeriesId, seriesReelIsActive, seriesTitle } from '@/lib/series-status';
import {
  SERIES_MAP_STATE,
  seriesBoardDemos,
  seriesMapCount,
  seriesMapKeys,
  seriesMapSummary,
  seriesPov,
  seriesReadySummary,
  type SeriesBoardDemo,
} from '@/lib/produce/series-board';
import { creatingHref } from '@/lib/produce/creating';
import { planSeriesFullDemo, seriesFullDemoRounds } from '@/lib/produce/series-full';
import { planSeriesShort, type SeriesShortPlan } from '@/lib/produce/series-short';
import { formatClock } from '@/lib/produce/short-selection';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useMatches, useParseDemoMutation, useScanDemoMutation } from '@/lib/studio-query/use-demos';
import { useCreateVideoMutation, useVideos } from '@/lib/studio-query/use-videos';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { PageHeader } from '@/components/ds/page-header';
import { Surface } from '@/components/ds/surface';
import { CaptureGateSlot, useCaptureGate } from '@/components/produce/capture-gate-slot';
import { LoadErrorPanel } from '@/components/produce/workspace-status';
import { PlayerPicker } from '@/components/upload/player-picker';
import { CompileVideosDialog, compileCandidatesFromVideos } from '@/components/videos/compile-videos-dialog';
import { SeriesMapCard, seriesMapName } from './series-map-card';
import { useSeriesJoin, type SeriesJoin } from './use-series-join';

const POLL_MS = 2500;

export function SeriesBoard({ id, format }: { id: string; format: ProduceFormat }): ReactNode {
  const valid = isSeriesId(id);
  const activity = useStudioActivity();
  const seriesQuery = useQuery<SeriesDemo[]>({
    queryKey: studioQueryKeys.jobs.series(id),
    queryFn: () => api.getSeries(id),
    enabled: valid,
    refetchInterval: (q) => {
      if (!activity.windowActive) return false;
      const pending = seriesBoardDemos(q.state.data ?? []).some((demo) => demo.state === SERIES_MAP_STATE.analyzing);
      if (!pending) return false;
      return activity.sseConnected ? STUDIO_POLL_INTERVALS.sseFallbackMs : POLL_MS;
    },
  });
  const toStart = (
    <Button asChild variant="primary">
      <Link href={flowHref(format)}>Elegir partida</Link>
    </Button>
  );

  if (valid && seriesQuery.isPending) return <LoadingState />;
  if (valid && seriesQuery.isError && !seriesQuery.data) {
    const offline = (seriesQuery.error as { code?: string }).code === SERVICE_UNAVAILABLE_CODE;
    return (
      <LoadErrorPanel
        kind={offline ? 'offline' : 'error'}
        title="No se pudo cargar la serie"
        onRetry={() => void seriesQuery.refetch()}
        actions={toStart}
      />
    );
  }
  const demos = seriesBoardDemos(seriesQuery.data ?? []);
  if (demos.length === 0) {
    return (
      <EmptyState
        icon={<Layers />}
        title="No encontramos esta serie"
        description="Puede que sus demos se hayan borrado. Añade las demos de la serie a la vez para crearla de nuevo."
        action={toStart}
      />
    );
  }
  return <SeriesReady key={`${id}:${format}`} id={id} format={format} demos={demos} />;
}

function latestReels(videos: readonly Video[], format: ProduceFormat): ReadonlyMap<string, Video> {
  const byJob = new Map<string, Video>();
  for (const video of videos) {
    if (video.jobId === undefined || outputType(video) !== format || byJob.has(video.jobId)) continue;
    byJob.set(video.jobId, video);
  }
  return byJob;
}

function createLabel(format: ProduceFormat, count: number, rendering: boolean): string {
  const short = format === PRODUCE_FORMAT.short;
  if (count === 1) return short ? 'Crear 1 Short' : 'Crear 1 vídeo';
  if (count > 1) return short ? `Crear ${count} Shorts` : `Crear ${count} vídeos`;
  return rendering ? 'Creando…' : 'Nada que crear';
}

function detailOf({
  demo,
  format,
  plan,
  failed,
  chosenRounds,
}: {
  demo: SeriesBoardDemo;
  format: ProduceFormat;
  plan: SeriesShortPlan | undefined;
  failed: boolean;
  chosenRounds: number | null;
}): string {
  if (format !== PRODUCE_FORMAT.short) {
    if (chosenRounds === 1) return '1 ronda elegida';
    if (chosenRounds !== null) return `${chosenRounds} rondas elegidas`;
    return demo.match ? `Partida entera · ${demo.match.rounds} rondas` : 'Partida entera';
  }
  if (failed) return 'No se pudieron leer las jugadas.';
  if (!plan) return 'Preparando jugadas…';
  return `${plan.playCount} ${plan.playCount === 1 ? 'jugada' : 'jugadas'} · ${formatClock(plan.seconds)}`;
}

function SeriesReady({ id, format, demos: listed }: { id: string; format: ProduceFormat; demos: SeriesBoardDemo[] }): ReactNode {
  const router = useRouter();
  const queryClient = useQueryClient();
  const short = format === PRODUCE_FORMAT.short;
  const matchesQuery = useMatches();
  const videosQuery = useVideos();
  const createVideo = useCreateVideoMutation();
  const parseDemo = useParseDemoMutation();
  const scanDemo = useScanDemoMutation();
  const [creating, setCreating] = useState(false);
  const [working, setWorking] = useState<ReadonlySet<string>>(new Set());
  const [problems, setProblems] = useState<ReadonlyMap<string, string>>(new Map());
  const [compileOpen, setCompileOpen] = useState(false);
  const demos = listed.map((demo) => (working.has(demo.jobId) ? { ...demo, state: SERIES_MAP_STATE.analyzing } : demo));

  const matches = matchesQuery.data ?? [];
  const pov = seriesPov(matches, id);
  const matchOf = new Map(matches.map((match) => [match.id, match]));
  const reels = latestReels(videosQuery.data ?? [], format);
  const ready = demos.filter((demo) => demo.state === SERIES_MAP_STATE.ready);
  const unpicked = demos.filter((demo) => demo.state === SERIES_MAP_STATE.unpicked);

  const rosters = useQueries({
    queries: unpicked.map((demo) => ({
      queryKey: studioQueryKeys.jobs.scan(demo.jobId),
      queryFn: () => api.getScan(demo.jobId),
    })),
  });
  const rosterOf = new Map<string, DemoPlayer[]>(
    unpicked.flatMap((demo, index) => {
      const scan = rosters[index]?.data;
      return scan ? [[demo.jobId, scan.players] as const] : [];
    }),
  );

  const shortPlans = useQueries({
    queries: ready.map((demo) => ({
      queryKey: ['produce', 'series-short', demo.jobId],
      queryFn: () => planSeriesShort(demo.jobId),
      enabled: short,
      staleTime: 0,
    })),
  });
  const planOf = new Map<string, SeriesShortPlan>(
    ready.flatMap((demo, index) => {
      const plan = shortPlans[index]?.data;
      return plan ? [[demo.jobId, plan] as const] : [];
    }),
  );

  const fullRounds = useQueries({
    queries: ready.map((demo) => ({
      queryKey: ['produce', 'series-full-rounds', demo.jobId],
      queryFn: () => seriesFullDemoRounds(demo.jobId),
      enabled: !short,
      staleTime: 0,
    })),
  });
  const roundsOf = new Map(ready.map((demo, index) => [demo.jobId, fullRounds[index]?.data ?? null] as const));

  const pending = ready.filter((demo) => {
    const reel = reels.get(demo.jobId);
    if (reel && reel.status !== 'failed') return false;
    return !short || Boolean(planOf.get(demo.jobId)?.request);
  });
  const failedPlans = new Map(
    ready.flatMap((demo, index) => {
      const query = shortPlans[index];
      return query?.isError ? [[demo.jobId, () => void query.refetch()] as const] : [];
    }),
  );
  const [joinWithoutMissing, setJoinWithoutMissing] = useState(false);
  const cannotMake = (demo: SeriesBoardDemo): boolean =>
    !reels.has(demo.jobId) && (demo.state === SERIES_MAP_STATE.failed || demo.state === SERIES_MAP_STATE.unpicked);
  const missing = demos.flatMap((demo, index) => (cannotMake(demo) ? [seriesMapName(demo, index)] : []));
  const allMade = demos.every(
    (demo) => reels.get(demo.jobId)?.status === 'ready' || (joinWithoutMissing && cannotMake(demo)),
  );
  const made = demos.flatMap((demo) => {
    const reel = reels.get(demo.jobId);
    return reel ? [reel] : [];
  });
  const candidates = compileCandidatesFromVideos(made);
  const rendering = made.some((video) => seriesReelIsActive(video.status));
  const join = useSeriesJoin({
    key: `cliphub.series-join.v1:${id}:${format}`,
    candidates,
    source: made.map((video) => `${video.id}:${video.createdAt}:${video.downloadUrl ?? ''}`).join(),
    waiting: !allMade || creating,
  });
  const capture = useCaptureGate({ jobId: pending[0]?.jobId ?? '', captureNeeded: pending.length > 0, hideDiskWarning: false });
  const desktop = currentEdition() === 'desktop';

  const reelHref = (video: Video | undefined): string | null => (video ? creatingHref(video.id, id) : null);

  const note = (jobId: string, text: string | null): void =>
    setProblems((current) => {
      const next = new Map(current);
      if (text === null) next.delete(jobId);
      else next.set(jobId, text);
      return next;
    });

  async function during(jobId: string, work: () => Promise<void>): Promise<void> {
    setWorking((current) => new Set(current).add(jobId));
    note(jobId, null);
    try {
      await work();
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.series(id) });
    } finally {
      setWorking((current) => new Set([...current].filter((item) => item !== jobId)));
    }
  }

  const pick = (jobId: string, steamId: string): Promise<void> =>
    during(jobId, async () => {
      try {
        await parseDemo.mutateAsync({ jobId, steamId });
      } catch (err) {
        note(jobId, demoSeriesParseError(err));
      }
    });

  const addAgain = (jobId: string, file: File): Promise<void> =>
    during(jobId, async () => {
      try {
        const scan = await scanDemo.mutateAsync({ file, opts: { seriesId: id } });
        if (pov && scan.players.some((player) => player.steamId === pov.steamId)) {
          await parseDemo.mutateAsync({ jobId: scan.jobId, steamId: pov.steamId });
        }
      } catch (err) {
        note(jobId, pov ? demoParseError(err) : demoScanError(err));
      }
    });

  async function createAll(): Promise<void> {
    setCreating(true);
    for (const demo of pending) {
      note(demo.jobId, null);
      try {
        const { request, problem } = await (short ? planSeriesShort(demo.jobId) : planSeriesFullDemo(demo.jobId));
        if (!request) {
          if (problem) note(demo.jobId, problem);
          continue;
        }
        const video = await createVideo.mutateAsync(request);
        if (video.status === 'failed') {
          note(demo.jobId, parseFailureReason(video.failureReason, { fullDemo: !short }).message);
        }
      } catch {
        note(demo.jobId, 'No se pudo poner el vídeo en cola. Abre este mapa para ver el motivo.');
      }
    }
    setCreating(false);
  }

  if (unpicked.length === demos.length && rosterOf.size === demos.length && working.size === 0 && problems.size === 0) {
    const aggregated = aggregateGroupedSeriesRoster(
      demos.map((demo) => ({ fileName: demo.fileName, jobId: demo.jobId, players: rosterOf.get(demo.jobId) ?? [] })),
    );
    return (
      <PlayerPicker
        players={aggregated}
        help="Se elige una vez para toda la serie."
        seriesMapCount={seriesMapCount(demos)}
        tone={format}
        onOtherMatch={() => router.push(flowHref(format))}
        onPick={(steamId) => {
          for (const demo of demos) {
            if (rosterOf.get(demo.jobId)?.some((player) => player.steamId === steamId)) void pick(demo.jobId, steamId);
          }
        }}
      />
    );
  }

  const mapKeys = seriesMapKeys(demos);
  const summary = seriesMapSummary(demos.map((demo, index) => ({ map: mapKeys[index] ?? '', state: demo.state })));

  return (
    <div className="flex flex-col gap-5">
      {videosQuery.isError && !videosQuery.data ? (
        <p role="alert" className="flex items-center gap-2 text-xs text-(--sp-danger)">
          No se pudieron leer tus vídeos.
          <Button type="button" variant="secondary" size="sm" onClick={() => void videosQuery.refetch()}>
            Reintentar
          </Button>
        </p>
      ) : null}
      <PageHeader
        title={seriesTitle(seriesMapCount(demos))}
        description={[pov?.name, seriesReadySummary(summary), 'Un vídeo por mapa'].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {desktop && candidates.length >= 2 ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => setCompileOpen(true)}>
                <Clapperboard aria-hidden />
                Unir vídeos
              </Button>
            ) : null}
            <Button asChild variant="ghost" size="sm">
              <Link href={flowHref(format)}>Elegir otra partida</Link>
            </Button>
          </div>
        }
      />
      {desktop && candidates.length >= 2 ? (
        <CompileVideosDialog open={compileOpen} onOpenChange={setCompileOpen} candidates={candidates} />
      ) : null}

      <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
        {demos.map((demo, index) => (
          <li key={demo.jobId} className="flex">
            <SeriesMapCard
              demo={demo}
              name={seriesMapName(demo, index)}
              pov={pov}
              player={matchOf.get(demo.jobId)?.player}
              reel={reels.get(demo.jobId)}
              reelHref={reelHref(reels.get(demo.jobId))}
              detail={detailOf({ demo, format, plan: planOf.get(demo.jobId), failed: failedPlans.has(demo.jobId), chosenRounds: roundsOf.get(demo.jobId) ?? null })}
              onRetry={failedPlans.get(demo.jobId) ?? null}
              problem={problems.get(demo.jobId) ?? planOf.get(demo.jobId)?.problem ?? null}
              editHref={produceHref(demo.jobId, format, id)}
              editLabel={short ? 'Cambiar jugadas' : 'Ajustar'}
              roster={rosterOf.get(demo.jobId) ?? null}
              busy={working.has(demo.jobId) || creating}
              onPickPlayer={(steamId) => void pick(demo.jobId, steamId)}
              onAddAgain={(file) => void addAgain(demo.jobId, file)}
            />
          </li>
        ))}
      </ul>

      <Surface level="z2" radius="card" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        {desktop ? (
          <JoinChoice
            join={join}
            missing={joinWithoutMissing ? [] : missing}
            onJoinWithoutMissing={() => setJoinWithoutMissing(true)}
          />
        ) : (
          <span />
        )}
        <div className="flex min-w-40 justify-end">
          <CaptureGateSlot control={capture}>
            <Button
              type="button"
              variant="primary"
              size="lg"
              disabled={pending.length === 0 || videosQuery.data === undefined}
              loading={creating}
              loadingText="Poniendo en cola…"
              onClick={() => void createAll()}
            >
              {createLabel(format, pending.length, rendering)}
            </Button>
          </CaptureGateSlot>
        </div>
      </Surface>
    </div>
  );
}

function JoinChoice({
  join,
  missing,
  onJoinWithoutMissing,
}: {
  join: SeriesJoin;
  missing: readonly string[];
  onJoinWithoutMissing: () => void;
}): ReactNode {
  return (
    <div className="flex flex-col items-start gap-1.5 text-[13px] text-(--sp-ink-1)">
      <label className="flex cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          className="size-4 accent-(--sp-brand-pulse)"
          checked={join.wanted}
          onChange={(event) => join.setWanted(event.target.checked)}
        />
        Unir también en un solo vídeo, en el orden de la serie
      </label>
      {join.wanted && join.state === 'idle' ? (
        <span className="text-xs text-(--sp-ink-3)">Se unirán cuando estén todos, con esta pantalla abierta.</span>
      ) : null}
      {join.wanted && join.state === 'idle' && missing.length > 0 ? (
        <span className="flex flex-wrap items-center gap-2 text-xs text-(--sp-warning)">
          Sin vídeo posible: {missing.join(', ')}.
          <Button type="button" variant="secondary" size="sm" onClick={onJoinWithoutMissing}>
            Unir sin lo que falta
          </Button>
        </span>
      ) : null}
      {join.state === 'joining' ? (
        <span role="status" className="text-xs text-(--sp-ink-2)">
          Uniendo los vídeos…
        </span>
      ) : null}
      {join.wanted && join.state === 'done' ? (
        <Button type="button" variant="secondary" size="sm" onClick={() => void join.download()}>
          Descargar el vídeo unido
        </Button>
      ) : null}
      {join.state === 'failed' ? (
        <span role="alert" className="flex items-center gap-2 text-xs text-(--sp-danger)">
          No se pudieron unir los vídeos.
          <Button type="button" variant="secondary" size="sm" onClick={join.retry}>
            Reintentar
          </Button>
        </span>
      ) : null}
    </div>
  );
}

function LoadingState(): ReactNode {
  return (
    <div className="flex flex-col gap-5" role="status" aria-label="Cargando la serie">
      <div className="h-8 w-64 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-56 animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
        ))}
      </div>
    </div>
  );
}
