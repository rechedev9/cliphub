'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Clapperboard, Layers } from 'lucide-react';
import { api } from '@/lib/api';
import { currentEdition } from '@/lib/edition-routes';
import { SERVICE_UNAVAILABLE_CODE } from '@/lib/api/types';
import type { RosterMatch, SeriesDemo, Video } from '@/lib/api/types';
import {
  isSeriesId,
  seriesReelIsActive,
  seriesReelLabel,
  seriesReelTone,
  seriesStatusLabel,
  seriesStatusTone,
  seriesStatusIsPending,
  seriesStatusIsForgeable,
  summarizeSeriesStatuses,
  seriesTitle,
  type SeriesStatusTone,
} from '@/lib/series-status';
import { outputType } from '@/lib/clips/hub';
import { flowHref, PRODUCE_FORMAT, produceHref, type ProduceFormat } from '@/lib/clips/routes';
import { prettyMapName } from '@/lib/format';
import { groupSeriesDemos, representativeSeriesStatus, type SeriesGroup } from '@/lib/series-grouping';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useVideos } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge, type BadgeProps } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { PageHeader } from '@/components/ds/page-header';
import { Surface } from '@/components/ds/surface';
import { LoadErrorPanel, OperationProgress } from '@/components/produce/workspace-status';
import { CompileVideosDialog, compileCandidatesFromVideos } from '@/components/videos/compile-videos-dialog';

const FAST_MS = 2500;
const CAPTURE_MS = 4000;

function isServiceUnavailable(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === SERVICE_UNAVAILABLE_CODE;
}

function demoTitle(demo: SeriesDemo, index: number): string {
  if (demo.match) return prettyMapName(demo.match.map);
  if (demo.fileName) return demo.fileName;
  return `Mapa ${index + 1}`;
}

function seriesDescription(statuses: readonly string[]): string {
  const { ready, pending, failed, skipped } = summarizeSeriesStatuses(statuses);
  const parts: string[] = [];
  if (ready > 0) parts.push(ready === 1 ? '1 mapa con jugadas listas' : `${ready} mapas con jugadas listas`);
  if (pending > 0) parts.push(`${pending} analizando`);
  if (failed > 0) parts.push(failed === 1 ? '1 fallido' : `${failed} fallidos`);
  if (skipped > 0) parts.push(`${skipped} sin jugador`);
  if (parts.length === 0) return 'Sin demos en la serie.';
  return `${parts.join(' · ')}.`;
}

function latestReelPerJob({
  demos,
  videos,
  format,
}: {
  demos: readonly SeriesDemo[];
  videos: readonly Video[];
  format: ProduceFormat;
}): ReadonlyMap<string, Video> {
  const jobIds = new Set(demos.map((d) => d.jobId));
  const byJob = new Map<string, Video>();
  for (const video of videos) {
    if (video.jobId === undefined || !jobIds.has(video.jobId)) continue;
    if (format === PRODUCE_FORMAT.full && outputType(video) !== PRODUCE_FORMAT.full) continue;
    if (!byJob.has(video.jobId)) byJob.set(video.jobId, video);
  }
  return byJob;
}

const BADGE_TONE: Record<SeriesStatusTone, NonNullable<BadgeProps['tone']>> = {
  pending: 'neutral',
  ready: 'brand',
  progress: 'warning',
  done: 'success',
  failed: 'danger',
};

const NODE_TONE_CLASS: Record<SeriesStatusTone, string> = {
  pending: 'border-(--sp-hairline-strong) text-(--sp-ink-2)',
  ready: 'border-(--sp-brand-pulse)/60 text-(--sp-ink-1)',
  progress: 'border-(--sp-warning)/60 text-(--sp-warning)',
  done: 'border-(--sp-success)/60 text-(--sp-success)',
  failed: 'border-(--sp-danger)/60 text-(--sp-danger)',
};

const RAIL_TONE_CLASS: Record<SeriesStatusTone, string> = {
  pending: 'bg-(--sp-hairline)',
  ready: 'bg-(--sp-brand-pulse)/45',
  progress: 'bg-(--sp-warning)/45',
  done: 'bg-(--sp-success)/45',
  failed: 'bg-(--sp-danger)/45',
};

function demoTone(demo: SeriesDemo, reel: Video | undefined): SeriesStatusTone {
  return reel ? seriesReelTone(reel.status) : seriesStatusTone(demo.status);
}

function demoLabel(demo: SeriesDemo, reel: Video | undefined): string {
  return reel ? seriesReelLabel(reel.status) : seriesStatusLabel(demo.status);
}

function representativeDemo(demos: readonly SeriesDemo[]): SeriesDemo {
  const status = representativeSeriesStatus(demos.map((d) => d.status));
  return demos.find((d) => d.status === status) ?? demos[0];
}

export function SeriesProgress({ id, format }: { id: string; format: ProduceFormat }): ReactNode {
  const loadHref = flowHref(format);
  const valid = isSeriesId(id);
  const activity = useStudioActivity();
  const videosQuery = useVideos({ enabled: valid });
  const [compileOpen, setCompileOpen] = useState(false);

  const seriesQuery = useQuery<SeriesDemo[]>({
    queryKey: studioQueryKeys.jobs.series(id),
    queryFn: () => api.getSeries(id),
    enabled: valid,
    refetchInterval: (q) => {
      if (!activity.windowActive) return false;
      const list = q.state.data;
      if (!list) return false;
      const reels = latestReelPerJob({ demos: list, videos: videosQuery.data ?? [], format });
      const pending =
        list.some((d) => seriesStatusIsPending(d.status)) ||
        Array.from(reels.values()).some((v) => seriesReelIsActive(v.status));
      if (!pending) return false;
      if (activity.sseConnected) return STUDIO_POLL_INTERVALS.sseFallbackMs;
      return activity.captureActive ? CAPTURE_MS : FAST_MS;
    },
  });

  if (!valid) {
    return (
      <EmptyState
        icon={<Layers />}
        title="Serie no encontrada"
        description="Ese enlace de serie no es válido. Carga varias demos a la vez para empezar una serie nueva."
        action={
          <Button asChild variant="primary">
            <Link href={loadHref}>Cargar demos</Link>
          </Button>
        }
      />
    );
  }

  if (seriesQuery.isPending) {
    return <LoadingState />;
  }

  const demos = seriesQuery.data ?? null;
  if (demos === null && seriesQuery.isError) {
    return (
      <LoadErrorPanel
        kind={isServiceUnavailable(seriesQuery.error) ? 'offline' : 'error'}
        title="No se pudo cargar la serie"
        onRetry={() => void seriesQuery.refetch()}
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href={loadHref}>Cargar demos</Link>
          </Button>
        }
      />
    );
  }

  const list = demos ?? [];
  if (list.length === 0) {
    return (
      <EmptyState
        icon={<Layers />}
        title="No encontramos esta serie"
        description="Puede que sus demos se hayan borrado o que el enlace sea de una sola partida. Carga las demos de tu bo3/bo5 para crear una serie."
        action={
          <Button asChild variant="primary">
            <Link href={loadHref}>Cargar demos</Link>
          </Button>
        }
      />
    );
  }

  const reelByJob = latestReelPerJob({ demos: list, videos: videosQuery.data ?? [], format });
  const groups = groupSeriesDemos(list);
  const orderedSeriesVideos = groups.flatMap((group) =>
    group.demos.flatMap((demo) => {
      const reel = reelByJob.get(demo.jobId);
      return reel ? [reel] : [];
    }),
  );
  const compileCandidates = compileCandidatesFromVideos(orderedSeriesVideos);
  const mapStatuses = groups.map((g) => representativeSeriesStatus(g.demos.map((d) => d.status)));
  const workingTitles = groups
    .map((group, index) => ({ group, index }))
    .filter(({ group }) =>
      group.demos.some((d) => {
        const reel = reelByJob.get(d.jobId);
        return seriesStatusIsPending(d.status) || (reel !== undefined && seriesReelIsActive(reel.status));
      }),
    )
    .map(({ group, index }) => demoTitle(group.demos.find((d) => d.match) ?? group.demos[0], index));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={seriesTitle(groups.length)}
        description={seriesDescription(mapStatuses)}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {currentEdition() === 'desktop' && compileCandidates.length >= 2 ? (
              <Button type="button" variant="primary" size="sm" onClick={() => setCompileOpen(true)}>
                <Clapperboard aria-hidden />
                Unir vídeos
              </Button>
            ) : null}
            <Button asChild variant="secondary" size="sm">
              <Link href={loadHref}>Cargar otra serie</Link>
            </Button>
          </div>
        }
      />
      {currentEdition() === 'desktop' && compileCandidates.length >= 2 ? (
        <CompileVideosDialog open={compileOpen} onOpenChange={setCompileOpen} candidates={compileCandidates} />
      ) : null}

      {workingTitles.length > 0 ? (
        <Surface level="z2" radius="card" className="px-4 py-3.5">
          <OperationProgress
            stage={workingTitles.length === 1 ? 'Analizando 1 mapa' : `Analizando ${workingTitles.length} mapas`}
            detail={workingTitles.join(' · ')}
          />
        </Surface>
      ) : null}

      <ol className="flex flex-col gap-4">
        {groups.map((group, i) => (
          <SeriesSpineItem
            key={group.demos.length === 1 ? group.demos[0].jobId : group.key}
            group={group}
            index={i}
            last={i === groups.length - 1}
            seriesId={id}
            format={format}
            reelByJob={reelByJob}
          />
        ))}
      </ol>
    </div>
  );
}

function SeriesSpineItem({
  group,
  index,
  last,
  seriesId,
  format,
  reelByJob,
}: {
  group: SeriesGroup<SeriesDemo>;
  index: number;
  last: boolean;
  seriesId: string;
  format: ProduceFormat;
  reelByJob: ReadonlyMap<string, Video>;
}): ReactNode {
  const lead = representativeDemo(group.demos);
  const tone = demoTone(lead, reelByJob.get(lead.jobId));

  return (
    <li className="flex gap-4 sm:gap-5">
      <div className="relative flex w-10 shrink-0 justify-center">
        <span
          aria-hidden
          className={cn(
            'z-10 grid size-10 place-items-center rounded-[var(--sp-radius-control)] border bg-(--sp-surface-shell) font-mono text-xs font-semibold tabular-nums',
            NODE_TONE_CLASS[tone],
          )}
        >
          {String(index + 1).padStart(2, '0')}
        </span>
        {last ? null : (
          <span aria-hidden className={cn('absolute inset-x-0 top-11 -bottom-4 mx-auto w-px', RAIL_TONE_CLASS[tone])} />
        )}
      </div>
      <SeriesMapCard group={group} index={index} seriesId={seriesId} format={format} reelByJob={reelByJob} />
    </li>
  );
}

function SeriesMapCard({
  group,
  index,
  seriesId,
  format,
  reelByJob,
}: {
  group: SeriesGroup<SeriesDemo>;
  index: number;
  seriesId: string;
  format: ProduceFormat;
  reelByJob: ReadonlyMap<string, Video>;
}): ReactNode {
  const head = group.demos.find((d) => d.match) ?? group.demos[0];
  const split = group.demos.length > 1;
  const single = split ? null : group.demos[0];
  const singleReel = single ? reelByJob.get(single.jobId) : undefined;
  const lead = representativeDemo(group.demos);
  const leadTone = demoTone(lead, reelByJob.get(lead.jobId));

  return (
    <Surface level="z2" radius="card" interactive className="flex min-w-0 flex-1 flex-col gap-3.5 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate text-[15px] font-semibold text-(--sp-ink-1)">{demoTitle(head, index)}</h2>
          <p className="text-xs text-(--sp-ink-3)">
            {split ? `${group.demos.length} partes` : null}
            {split && head.match ? ' · ' : null}
            {head.match ? `${head.match.rounds} rondas` : null}
            {!split && !head.match ? 'sin marcador todavía' : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:shrink-0 sm:justify-end">
          {head.match ? <MapScore match={head.match} /> : null}
          {split ? (
            <Badge tone={BADGE_TONE[leadTone]} dot size="sm">
              {demoLabel(lead, reelByJob.get(lead.jobId))}
            </Badge>
          ) : null}
          {single ? (
            <>
              <Badge tone={BADGE_TONE[demoTone(single, singleReel)]} dot size="sm">
                {demoLabel(single, singleReel)}
              </Badge>
              <ForgeLink demo={single} seriesId={seriesId} format={format} reel={singleReel} />
            </>
          ) : null}
        </div>
      </div>

      {single && single.status === 'failed' && single.failureReason ? <FailureNote>{single.failureReason}</FailureNote> : null}

      {split ? (
        <ol className="flex flex-col gap-2 border-l border-(--sp-hairline-strong) pl-3 sm:pl-4">
          {group.demos.map((demo, partIndex) => (
            <li key={demo.jobId}>
              <SeriesPart
                demo={demo}
                partIndex={partIndex}
                seriesId={seriesId}
                format={format}
                reel={reelByJob.get(demo.jobId)}
              />
            </li>
          ))}
        </ol>
      ) : null}
    </Surface>
  );
}

function SeriesPart({
  demo,
  partIndex,
  seriesId,
  format,
  reel,
}: {
  demo: SeriesDemo;
  partIndex: number;
  seriesId: string;
  format: ProduceFormat;
  reel: Video | undefined;
}): ReactNode {
  const tone = demoTone(demo, reel);
  const failed = demo.status === 'failed';
  const reason = failed ? demo.failureReason : undefined;

  return (
    <div className="flex flex-col gap-1">
      <Surface
        level="z1"
        radius="control"
        className={cn(
          'flex flex-wrap items-center justify-between gap-3 px-3 py-2',
          failed && 'border-(--sp-danger)/45',
        )}
      >
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-(--sp-ink-1)">Parte {partIndex + 1}</span>
          {demo.match ? (
            <span className="font-mono text-xs tabular-nums text-(--sp-ink-2)">
              {demo.match.scoreT}-{demo.match.scoreCt}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2.5">
          <Badge tone={BADGE_TONE[tone]} dot size="sm">
            {demoLabel(demo, reel)}
          </Badge>
          <ForgeLink demo={demo} seriesId={seriesId} format={format} reel={reel} />
        </div>
      </Surface>
      {reason !== undefined ? <FailureNote attached>{reason}</FailureNote> : null}
    </div>
  );
}

const FORGE_LABEL: Record<ProduceFormat, { first: string; again: string }> = {
  [PRODUCE_FORMAT.short]: { first: 'Elegir jugadas', again: 'Otro reel' },
  [PRODUCE_FORMAT.full]: { first: 'Preparar demo completa', again: 'Volver a preparar' },
};

function ForgeLink({
  demo,
  seriesId,
  format,
  reel,
}: {
  demo: SeriesDemo;
  seriesId: string;
  format: ProduceFormat;
  reel: Video | undefined;
}): ReactNode {
  if (!seriesStatusIsForgeable(demo.status)) return null;
  const label = FORGE_LABEL[format];
  return (
    <Button asChild size="sm" variant={reel ? 'secondary' : 'primary'}>
      <Link href={produceHref(demo.jobId, format, seriesId)}>
        {reel ? label.again : label.first}
        <ChevronRight className="size-4" />
      </Link>
    </Button>
  );
}

function FailureNote({ children, attached = false }: { children: ReactNode; attached?: boolean }): ReactNode {
  return (
    <p
      className={cn(
        'rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)',
        attached && 'mt-0.5',
      )}
    >
      {children}
    </p>
  );
}

function MapScore({ match }: { match: RosterMatch }): ReactNode {
  const tWon = match.scoreT > match.scoreCt;
  const ctWon = match.scoreCt > match.scoreT;
  return (
    <span
      className="inline-flex items-center gap-2 font-mono text-[18px] font-semibold tabular-nums"
      aria-label={`Marcador ${match.scoreT} a ${match.scoreCt}`}
    >
      <span className={tWon ? 'text-(--sp-ink-1)' : 'text-(--sp-ink-3)'}>{match.scoreT}</span>
      <span aria-hidden className="h-5 w-px bg-(--sp-hairline-strong)" />
      <span className={ctWon ? 'text-(--sp-ink-1)' : 'text-(--sp-ink-3)'}>{match.scoreCt}</span>
    </span>
  );
}

function LoadingState(): ReactNode {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Cargando la serie">
      <div className="flex flex-col gap-2">
        <div className="h-7 w-64 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
      </div>
      <div className="flex flex-col gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-4 sm:gap-5">
            <div className="relative flex w-10 shrink-0 justify-center">
              <div className="size-10 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-card)" />
              {i < 2 ? <span aria-hidden className="absolute inset-x-0 top-11 -bottom-4 mx-auto w-px bg-(--sp-hairline)" /> : null}
            </div>
            <div className="h-24 flex-1 animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-card)" />
          </div>
        ))}
      </div>
    </div>
  );
}
