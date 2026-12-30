'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import { ChevronDown, Loader2 } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { parseFailureReason } from '@/lib/api/failure-reason';
import type { Video } from '@/lib/api/types';
import { captureProgressPercent } from '@/lib/capture-progress';
import { isHighlightsVideo } from '@/lib/clips/hub';
import { RESULTS_HREF } from '@/lib/clips/routes';
import { videoDisplayTitle } from '@/lib/clips/results';
import { stallNotice } from '@/lib/job-stall';
import {
  failedVideoCountLabel,
  failedVideos,
  type ShellJob,
  type ShellJobStage,
} from '@/lib/shell-activity';
import { toStudioApiError } from '@/lib/studio-query/api-error';
import { useCancelJobMutation } from '@/lib/studio-query/use-demos';
import { useCancelStreamMutation } from '@/lib/studio-query/use-streams';
import { useVideos } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { ProgressBar } from '@/components/ds/progress-bar';

const STAGE_META: Record<ShellJobStage, { tag: string; sub: string; tone: string }> = {
  recording: {
    tag: 'REC',
    sub: 'CS2 + HLAE grabando · no toques el juego',
    tone: 'text-(--sp-brand-pulse)',
  },
  composing: {
    tag: 'Render',
    sub: 'Renderizando vídeo',
    tone: 'text-(--sp-ink-1)',
  },
  parsing: {
    tag: 'Analizando demo',
    sub: 'Las rondas y los jugadores aparecen al terminar',
    tone: 'text-(--sp-ink-1)',
  },
  acquiring: {
    tag: 'Descarga',
    sub: 'Descargando vídeo de origen',
    tone: 'text-(--sp-ink-1)',
  },
  queued: {
    tag: 'En cola',
    sub: 'Empieza al acabar el trabajo actual',
    tone: 'text-(--sp-ink-3)',
  },
};

const STALL_TICK_MS = 30_000;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), STALL_TICK_MS);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function pillTag(job: ShellJob): string {
  const { tag } = STAGE_META[job.stage];
  if (job.progress === null) return tag;
  if (job.stage === 'recording') return `${tag} R${job.progress.done}/${job.progress.total}`;
  if (job.stage === 'composing') return `${tag} ${captureProgressPercent(job.progress)} %`;
  return tag;
}

function StageIndicator({ stage }: { stage: ShellJobStage }): ReactElement {
  if (stage === 'recording') {
    return <span aria-hidden className="live-pulse size-2 shrink-0 rounded-full bg-(--sp-brand-pulse)" />;
  }
  if (stage === 'composing') {
    return <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin text-(--sp-brand-pulse)" />;
  }
  if (stage === 'queued') {
    return <span aria-hidden className="size-2 shrink-0 rounded-full border border-(--sp-ink-3)" />;
  }
  return <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin text-(--sp-ink-2)" />;
}

function StageEstimate({ job }: { job: ShellJob }): ReactElement | null {
  const percent = job.progress ? captureProgressPercent(job.progress) : 0;
  const [sample, setSample] = useState(() => ({ start: Date.now(), initial: percent, last: percent, updated: Date.now() }));
  useEffect(() => {
    setSample((prev) => {
      if (prev.last === percent) return prev;
      const updated = Date.now();
      if (percent < prev.last) return { start: updated, initial: percent, last: percent, updated };
      return { ...prev, last: percent, updated };
    });
  }, [percent]);
  const now = useNow(true);
  const elapsed = sample.updated - sample.start;
  const change = sample.last - sample.initial;
  if (change < 5 || elapsed < 15000 || now - sample.updated > 60000 || percent >= 100) return null;
  const minutes = Math.ceil((100 - percent) * elapsed / change / 60000);
  return <span className="hidden shrink-0 text-(--sp-ink-2) xl:inline" title="Tiempo estimado para este paso">≈ {minutes} min</span>;
}

export function DesktopJobPill(): ReactElement {
  const activity = useStudioActivity();
  const videos = useVideos().data;
  const failed = failedVideos(videos ?? []);
  const failedCount = failed.length;
  const [open, setOpen] = useState(false);
  const now = useNow(open);

  const [top] = activity.jobs;
  const activeCount = activity.counts.total - activity.counts.queued;
  const queuedCount = activity.counts.queued;
  const extraCount = activity.jobs.length - 1;

  let pillLabel = 'Trabajos: sin trabajos activos';
  if (top !== undefined) {
    pillLabel = failedCount > 0
      ? `Trabajos: ${pillTag(top)}, ${top.title}, ${failedVideoCountLabel(failedCount)}`
      : `Trabajos: ${pillTag(top)}, ${top.title}`;
  } else if (failedCount > 0) {
    pillLabel = `Trabajos: ${failedVideoCountLabel(failedCount)}`;
  }

  let summary = 'Actividad · Sin trabajos';
  if (activity.jobs.length > 0) {
    summary = failedCount > 0
      ? `Actividad · ${activeCount} activos · ${queuedCount} en cola · ${failedCount} con error`
      : `Actividad · ${activeCount} activos · ${queuedCount} en cola`;
  } else if (failedCount > 0) {
    summary = `Actividad · ${failedVideoCountLabel(failedCount)}`;
  }

  let pillBody: ReactElement;
  if (top !== undefined) {
    pillBody = (
      <>
        <StageIndicator stage={top.stage} />
        <span className={cn('font-mono tabular-nums', STAGE_META[top.stage].tone)}>{pillTag(top)}</span>
        {top.progress && <StageEstimate key={[top.id, top.stage, top.progress.stage].join('/')} job={top} />}
        {extraCount > 0 ? (
          <>
            <span aria-hidden className="h-3 w-px shrink-0 bg-(--sp-hairline-strong)" />
            <span className="font-mono text-(--sp-ink-2) tabular-nums">+{extraCount}</span>
          </>
        ) : null}
      </>
    );
  } else if (failedCount > 0) {
    pillBody = (
      <>
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--sp-warning)" />
        <span className="truncate text-(--sp-ink-1)">{failedVideoCountLabel(failedCount)}</span>
      </>
    );
  } else {
    pillBody = (
      <>
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--sp-ink-3)" />
        <span className="truncate text-(--sp-ink-3)">Sin trabajos activos</span>
      </>
    );
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          data-slot="desktop-job-pill"
          aria-label={pillLabel}
          className={cn(
            'inline-flex h-7 min-w-0 items-center gap-2 rounded-[var(--sp-radius-control)] border px-2.5 text-xs transition-colors duration-150',
            top?.stage === 'recording' || top?.stage === 'composing'
              ? 'border-(--sp-brand-pulse)/45 bg-(--sp-brand-pulse)/10 text-(--sp-ink-1) hover:bg-(--sp-brand-pulse)/15'
              : 'border-(--sp-hairline-strong) bg-(--sp-surface-card) text-(--sp-ink-2) hover:border-white/25 hover:bg-(--sp-surface-elevated) hover:text-(--sp-ink-1)',
            DS_FOCUS_RING,
          )}
        >
          {pillBody}
          <ChevronDown aria-hidden className="size-3 shrink-0 text-(--sp-ink-3)" />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={6}
          aria-label="Actividad"
          className="z-50 w-[390px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-[var(--sp-radius-modal)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-1) shadow-(--sp-rim-light) outline-none"
        >
          <div className="flex h-10 items-center justify-between gap-3 border-b border-(--sp-hairline) px-3.5 text-xs text-(--sp-ink-3)">
            <span className="min-w-0 truncate tabular-nums">{summary}</span>
            <Link
              href={RESULTS_HREF}
              onClick={() => setOpen(false)}
              className={cn(
                'shrink-0 font-medium text-(--sp-ink-1) underline decoration-white/30 underline-offset-4 hover:decoration-white',
                DS_FOCUS_RING,
              )}
            >
              Ver en Mis vídeos
            </Link>
          </div>

          {activity.jobs.length === 0 && failedCount === 0 ? (
            <p className="px-3.5 py-4 text-xs text-(--sp-ink-2)">
              Aquí aparecerá el progreso de tus capturas y renders.
            </p>
          ) : (
            <div className="max-h-[60vh] overflow-y-auto">
              {activity.jobs.length > 0 ? (
                <ul>
                  {activity.jobs.map((job) => (
                    <li key={job.id} className="border-b border-(--sp-hairline)">
                      <JobRow
                        job={job}
                        since={activity.progressSince.get(job.id)}
                        now={now}
                        onNavigate={() => setOpen(false)}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
              {failedCount > 0 ? (
                <div className={cn(activity.jobs.length > 0 && 'border-t border-(--sp-hairline)')}>
                  {activity.jobs.length > 0 ? (
                    <p className="px-3.5 pt-2.5 text-xs text-(--sp-ink-3)">Con error</p>
                  ) : null}
                  <ul>
                    {failed.map((video) => (
                      <li key={video.id} className="border-b border-(--sp-hairline) last:border-b-0">
                        <FailedVideoRow video={video} onNavigate={() => setOpen(false)} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function FailedVideoRow({ video, onNavigate }: { video: Video; onNavigate: () => void }): ReactElement {
  const title = videoDisplayTitle(video, video.targetName);
  const fullDemo = video.editConfig?.fullDemo;
  const failure = parseFailureReason(video.failureReason, {
    fullDemo: fullDemo !== undefined && !isHighlightsVideo(video),
    fullDemoPlannerVersion: fullDemo?.document.planner_version,
  });
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-(--sp-ink-1)">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--sp-warning)" />
          <span className="truncate">{title}</span>
        </span>
        <span className="line-clamp-2 text-xs text-(--sp-ink-2)">{failure.message}</span>
      </span>
      <Button asChild variant="secondary" size="sm">
        <Link href={RESULTS_HREF} aria-label={`Ver el fallo de ${title}`} onClick={onNavigate}>
          Ver el fallo
        </Link>
      </Button>
    </div>
  );
}

function JobRow({
  job,
  since,
  now,
  onNavigate,
}: {
  job: ShellJob;
  since: number | undefined;
  now: number;
  onNavigate: () => void;
}): ReactElement {
  const stall = stallNotice(job, since, now);
  const meta = STAGE_META[job.stage];
  const percent = job.progress === null ? null : captureProgressPercent(job.progress);
  const subtitle = job.stage === 'composing' ? job.progress?.stage ?? meta.sub : meta.sub;

  return (
    <div className="flex flex-col">
      <Link
        href={job.href}
        onClick={onNavigate}
        className="flex flex-col gap-2 px-3.5 py-3 transition-colors duration-150 hover:bg-white/5"
      >
        <div className="flex items-center justify-between gap-2.5">
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-(--sp-ink-1)">
            <StageIndicator stage={job.stage} />
            <span className="truncate">{job.title}</span>
          </span>
          <span className={cn('shrink-0 font-mono text-xs tabular-nums', meta.tone)}>
            {pillTag(job)}
          </span>
        </div>

        <ProgressBar
          size="xs"
          tone={job.stage === 'recording' || job.stage === 'composing' ? 'brand' : 'neutral'}
          indeterminate={job.stage !== 'queued' && percent === null}
          value={job.stage === 'queued' ? 0 : (percent ?? 0)}
          label={job.title}
        />

        <span className="text-xs text-(--sp-ink-3)">{subtitle}</span>
      </Link>

      {job.cancel !== undefined ? (
        <CancelRow label={stall?.label ?? null} title={job.title} jobId={job.cancel.jobId} kind={job.cancel.kind} />
      ) : null}
    </div>
  );
}

function CancelRow({
  label,
  title,
  jobId,
  kind,
}: {
  label: string | null;
  title: string;
  jobId: string;
  kind?: 'job' | 'stream';
}): ReactElement {
  const cancelJobMutation = useCancelJobMutation();
  const cancelStreamMutation = useCancelStreamMutation();
  const [error, setError] = useState('');
  const cancelling = cancelJobMutation.isPending || cancelStreamMutation.isPending;

  const cancel = async (): Promise<void> => {
    setError('');
    try {
      await (kind === 'stream'
        ? cancelStreamMutation.mutateAsync(jobId)
        : cancelJobMutation.mutateAsync(jobId));
    } catch (err) {
      setError(toStudioApiError(err, { lead: 'No se pudo cancelar.' }).message);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 px-3.5 pb-3 text-xs" role="status">
      <div className="flex items-center justify-between gap-2.5">
        {label === null ? null : <span className="text-(--sp-warning)">{label}</span>}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          aria-label={`${cancelling ? 'Cancelando' : 'Cancelar'} ${title}`}
          className="ml-auto"
          disabled={cancelling}
          onClick={() => void cancel()}
        >
          {cancelling ? 'Cancelando…' : 'Cancelar'}
        </Button>
      </div>
      {error !== '' ? (
        <span className="text-(--sp-ink-2)">
          No se pudo cancelar: {error}. Vuelve a intentarlo o reinicia Studio.
        </span>
      ) : null}
    </div>
  );
}
