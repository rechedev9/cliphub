'use client';

import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Download, Mic } from 'lucide-react';
import { streamsApi, type StreamPlay, type StreamSummary } from '@/lib/api/streams';
import { STREAMS_HREF, streamEditorHref } from '@/lib/clips/routes';
import { errorMessage, formatStreamClock } from '@/lib/streams/plan';
import { isVoiceOnly, orderPlays, sameIds, summaryPlayIds } from '@/lib/streams/plays';
import { playTimeLabel } from '@/lib/streams/moments';
import { SUMMARY_VIDEO } from '@/lib/streams/subtitles';
import { summaryBulkChoice, summaryChoiceText, summaryDefaultIds } from '@/lib/streams/summary';
import { uncheckedWarmup, withoutWarmup } from '@/lib/streams/warmup';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useStartStreamSummaryMutation } from '@/lib/studio-query/use-streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { OperationProgress } from '@/components/produce/workspace-status';
import { clipStretch, StreamSubtitlesPanel } from '@/components/streams/stream-subtitles-panel';
import { useIgnoreWarmup, WarmupSwitch } from '@/components/streams/warmup-switch';

const POLL_MS = 2000;
const FAIL_MESSAGE = 'No pudimos crear el resumen. Vuelve a intentarlo.';
const POSTER_SECONDS = 1.5;

function startLabel(status: StreamSummary['status'], stale: boolean): string {
  if (status === 'failed') return 'Volver a intentar';
  return stale ? 'Rehacer resumen' : 'Crear resumen';
}

export function StreamSummaryNav({ jobId }: { jobId?: string }): ReactNode {
  return (
    <nav aria-label="Resumen del stream" className="flex w-full flex-wrap items-center gap-3">
      <Button asChild variant="ghost" size="sm" className="-ml-1.5 text-(--sp-ink-2)">
        <Link href={STREAMS_HREF}>
          <ChevronLeft aria-hidden />
          Tus proyectos
        </Link>
      </Button>
      <span className="text-sm font-semibold">Resumen · 16:9</span>
      {jobId ? (
        <Button asChild variant="secondary" size="sm" className="ml-auto">
          <Link href={streamEditorHref(jobId)}>Hacer Shorts</Link>
        </Button>
      ) : null}
    </nav>
  );
}

export function SummaryVideo({ src, label }: { src: string; label: string }): ReactNode {
  const poster = useRef<number | null>(null);
  return (
    <video
      src={src}
      aria-label={label}
      controls
      preload="metadata"
      className="size-full bg-black object-contain"
      onLoadedMetadata={(event) => {
        const video = event.currentTarget;
        if (video.currentTime !== 0 || !Number.isFinite(video.duration)) return;
        poster.current = Math.min(POSTER_SECONDS, video.duration / 2);
        video.currentTime = poster.current;
      }}
      onPlay={(event) => {
        const video = event.currentTarget;
        if (poster.current !== null && Math.abs(video.currentTime - poster.current) < 0.05) video.currentTime = 0;
        poster.current = null;
      }}
    />
  );
}

export function StreamSummaryCard({
  jobId,
  title,
  plays: foundPlays,
  warmupChecked,
  rescanning,
  rescanError,
  onRescan,
}: {
  jobId: string;
  title?: string;
  plays: readonly StreamPlay[];
  warmupChecked: boolean;
  rescanning: boolean;
  rescanError: string | null;
  onRescan: () => void;
}): ReactNode {
  const queryClient = useQueryClient();
  const { windowActive, captureActive } = useStudioActivity();
  const startSummaryMutation = useStartStreamSummaryMutation();
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const [subtitlesStale, setSubtitlesStale] = useState(false);
  const [ignoreWarmup, setIgnoreWarmup] = useIgnoreWarmup();
  const { plays, leftOut } = withoutWarmup(foundPlays, ignoreWarmup);

  const summaryQuery = useQuery<StreamSummary>({
    queryKey: studioQueryKeys.streams.summary(jobId),
    queryFn: () => streamsApi.getSummary(jobId),
    refetchInterval: (query) => {
      if (!windowActive || query.state.data?.status !== 'running') return false;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : POLL_MS;
    },
  });

  const summary = summaryQuery.data ?? null;
  const running = summary?.status === 'running';
  let requestError: string | null = null;
  if (summaryQuery.error) requestError = errorMessage(summaryQuery.error, FAIL_MESSAGE);
  else if (startSummaryMutation.error) requestError = errorMessage(startSummaryMutation.error, FAIL_MESSAGE);

  const covered = summary ? summaryPlayIds(summary, plays) : null;
  const selected = chosen ?? new Set(covered ?? summaryDefaultIds(plays));
  const ordered = orderPlays(plays, 'time');
  const selectedPlays = ordered.filter((play) => selected.has(play.id));
  const bulk = summaryBulkChoice(selected, plays);
  const hasKills = plays.some((play) => !isVoiceOnly(play));

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChosen(next);
  };

  const start = () => {
    startSummaryMutation.mutate(
      {
        jobId,
        playIds: selectedPlays.map((play) => play.id),
      },
      {
        onSuccess: (next) => {
          queryClient.setQueryData(studioQueryKeys.streams.summary(jobId), next);
        },
      },
    );
  };

  const done = summary?.status === 'done';
  const stale =
    done && (covered === null || !sameIds(covered, selectedPlays.map((play) => play.id)) || subtitlesStale);
  const videoUrl = done ? streamsApi.summaryVideoUrl(jobId, summary.rendered_at) : null;
  const canStart = !running && !startSummaryMutation.isPending && selectedPlays.length > 0;
  const stretches = selectedPlays.map(clipStretch);

  return (
    <WorkspaceSplitLayout
      stepper={<StreamSummaryNav jobId={jobId} />}
      stage={
        <section aria-label="Tu resumen" className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-0.5">
            <h1 className="truncate font-display text-base font-semibold text-(--sp-ink-1)">
              {title ? `Resumen de ${title}` : 'Resumen del stream'}
            </h1>
            <p className="text-xs text-(--sp-ink-2)">
              Un vídeo horizontal 16:9 con las jugadas que elijas, una tras otra.
            </p>
          </div>

          <StageMonitor
            aspect="16:9"
            interactiveTilt={false}
            title={videoUrl ? 'Tu resumen' : 'Vídeo original'}
            subtitle={
              done && videoUrl
                ? `${summary.play_count} jugadas · ${formatStreamClock(summary.duration_seconds ?? 0)}`
                : 'VOD completo'
            }
            footer={
              done && videoUrl ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs tabular-nums text-(--sp-ink-2)">
                    {summary.play_count} jugadas · {formatStreamClock(summary.duration_seconds ?? 0)}
                  </span>
                  <Button asChild variant="primary" size="sm">
                    <a href={videoUrl} download="resumen.mp4">
                      <Download aria-hidden />
                      Guardar resumen
                    </a>
                  </Button>
                </div>
              ) : undefined
            }
          >
            {done && videoUrl ? (
              <SummaryVideo key={videoUrl} src={videoUrl} label="Resumen" />
            ) : (
              <SummaryVideo src={streamsApi.sourceUrl(jobId)} label="Vídeo original" />
            )}
          </StageMonitor>

          {summary === null && !requestError ? (
            <p className="text-xs text-(--sp-ink-3)">Comprobando...</p>
          ) : null}

          {summary !== null && !done && !running ? (
            <p className="text-xs text-(--sp-ink-2)">
              Elige las jugadas en el panel derecho y pulsa crear. Aparecerá en el monitor superior.
            </p>
          ) : null}

          {running ? (
            <OperationProgress
              stage="Creando resumen"
              detail="Puedes salir de esta pantalla: el resumen sigue creándose en este PC."
              percent={Math.round((summary.progress ?? 0) * 100)}
              tone="brand"
            />
          ) : null}

          {done && summary?.subtitles_notice ? (
            <p role="status" className="text-xs text-(--sp-warning)">
              {summary.subtitles_notice}
            </p>
          ) : null}

          {done && subtitlesStale ? (
            <p role="status" className="text-xs text-(--sp-warning)">
              Los subtítulos han cambiado desde que creaste el resumen. Rehazlo para aplicarlos.
            </p>
          ) : null}

          {summary?.status === 'failed' || requestError ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {requestError ?? summary?.error ?? FAIL_MESSAGE}
            </p>
          ) : null}
        </section>
      }
      inspector={
        <section aria-label="Jugadas del resumen" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-semibold text-(--sp-ink-1)">Jugadas del resumen</h2>
              <Badge size="sm">
                {selectedPlays.length} / {plays.length}
              </Badge>
            </div>
            {hasKills ? (
              <Button variant="ghost" size="sm" disabled={running} onClick={() => setChosen(bulk.next)}>
                {bulk.label}
              </Button>
            ) : null}
          </div>

          <WarmupSwitch
            ignore={ignoreWarmup}
            leftOut={leftOut}
            unchecked={uncheckedWarmup(foundPlays)}
            checked={warmupChecked}
            disabled={running}
            rescanning={rescanning}
            onChange={setIgnoreWarmup}
            onRescan={onRescan}
          />
          {rescanError ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {rescanError}
            </p>
          ) : null}

          <ul className="flex max-h-[28rem] flex-col divide-y divide-(--sp-hairline) overflow-y-auto rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) px-2.5">
            {ordered.map((play) => (
              <li key={play.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-xs text-(--sp-ink-1)">
                  <input
                    type="checkbox"
                    className="size-4 accent-(--sp-cta-bg)"
                    checked={selected.has(play.id)}
                    disabled={running}
                    onChange={() => toggle(play.id)}
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">{play.label}</span>
                  {isVoiceOnly(play) ? (
                    <Mic aria-label="Pico de voz" className="size-3.5 shrink-0 text-(--sp-ink-3)" />
                  ) : null}
                  <span className="shrink-0 tabular-nums text-(--sp-ink-3)">{playTimeLabel(play)}</span>
                </label>
              </li>
            ))}
          </ul>

          <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
            <summary className="cursor-pointer select-none font-display text-xs font-semibold text-(--sp-ink-1)">
              Subtítulos · opcional
            </summary>
            <div className="mt-3">
              <StreamSubtitlesPanel
                jobId={jobId}
                kind="summary"
                video={{ id: SUMMARY_VIDEO, windows: stretches }}
                stretches={stretches}
                disabled={running}
                renderKey={summary?.rendered_at ?? ''}
                onStale={setSubtitlesStale}
              />
            </div>
          </details>
        </section>
      }
      inspectorFooter={
        summary !== null && !running && (summary.status !== 'done' || stale) ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-(--sp-ink-2)">{summaryChoiceText(selectedPlays)}</p>
            <Button
              variant="primary"
              disabled={!canStart}
              loading={startSummaryMutation.isPending}
              onClick={start}
              className="w-full"
            >
              {startLabel(summary.status, stale)}
            </Button>
          </div>
        ) : undefined
      }
    />
  );
}
