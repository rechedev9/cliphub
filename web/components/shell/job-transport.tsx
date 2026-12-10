'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cancelJob, cancelStream } from '@/lib/api/cancel-job';
import { captureProgressPercent } from '@/lib/capture-progress';
import { currentEdition } from '@/lib/edition-routes';
import { stallNotice } from '@/lib/job-stall';
import { sectionForPath } from '@/lib/nav';
import { RESULTS_HREF } from '@/lib/clips/routes';
import {
  serverShellActivitySnapshot,
  shellActivitySnapshot,
  subscribeToShellActivity,
  type ShellJob,
  type ShellJobStage,
} from '@/lib/shell-activity';
import { cn } from '@/lib/utils';

const STAGE_META: Record<ShellJobStage, { tag: string; sub: string; tone: string }> = {
  recording: { tag: 'REC', sub: 'CS2 + HLAE grabando · no toques el juego', tone: 'text-stream-text' },
  composing: { tag: 'Montaje', sub: 'Montando el vídeo', tone: 'text-fg-1' },
  parsing: { tag: 'Analizando demo', sub: 'Las rondas y los jugadores aparecen al terminar', tone: 'text-fg-1' },
  acquiring: { tag: 'Descarga', sub: 'Descargando el vídeo de origen', tone: 'text-fg-1' },
  queued: { tag: 'En cola', sub: 'Empieza al acabar el REC actual', tone: 'text-fg-3' },
};

const PILL_CLASS =
  'flex min-h-7 min-w-0 items-center gap-2 rounded-md border border-border-strong bg-transparent px-2.5 text-meta';

export function JobTransport(): ReactElement | null {
  const pathname = usePathname();
  const activity = useSyncExternalStore(
    subscribeToShellActivity,
    shellActivitySnapshot,
    serverShellActivitySnapshot,
  );
  const [open, setOpen] = useState(false);
  const now = useNow(open);

  const [top] = activity.jobs;
  if (top === undefined && sectionForPath(pathname)?.area !== 'create') return null;

  const active = activity.jobs.filter((job) => job.stage !== 'queued').length;
  const queued = activity.jobs.length - active;
  const more = activity.jobs.length - 1;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={top === undefined ? 'Trabajos: sin trabajos activos' : `Trabajos: ${pillTag(top)}, ${top.title}`}
          className={cn(
            PILL_CLASS,
            'transition-colors duration-(--dur-fast) ease-standard hover:bg-surface-3',
            top?.stage === 'recording' ? 'border-stream/45' : null,
            top === undefined ? 'max-sm:hidden' : null,
          )}
        >
          {top === undefined ? (
            <>
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-fg-3" />
              <span className="text-fg-3">Sin trabajos activos</span>
            </>
          ) : (
            <>
              <StageIndicator stage={top.stage} />
              <span className={cn('tabular-nums', STAGE_META[top.stage].tone)}>{pillTag(top)}</span>
              {more > 0 ? (
                <>
                  <span aria-hidden className="h-3.5 w-px shrink-0 bg-border-strong" />
                  <span className="text-fg-2">{more} más</span>
                </>
              ) : null}
            </>
          )}
          <span aria-hidden className="text-fg-3">
            ▾
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Trabajos en marcha"
        className="w-[400px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border-border bg-surface-4 p-0"
      >
        <div className="flex min-h-10 items-center justify-between gap-3 border-b border-border-strong px-3.5 py-2 text-meta text-fg-3">
          <span>
            Trabajos · {activity.jobs.length === 0 ? 'nada en marcha' : `${active} activos · ${queued} en cola`}
          </span>
          <Link
            href={RESULTS_HREF}
            onClick={() => setOpen(false)}
            className="inline-flex min-h-10 items-center text-fg-1 underline decoration-fg-4 underline-offset-4 hover:decoration-fg-1"
          >
            Ver en Mis vídeos →
          </Link>
        </div>
        {activity.jobs.length === 0 ? (
          <p className="px-3.5 py-4 text-label text-fg-2">Aquí aparecerá el progreso de tus vídeos.</p>
        ) : (
          <ul>
            {activity.jobs.map((job) => (
              <li key={job.id} className="border-b border-border-subtle last:border-b-0">
                <JobRow job={job} since={activity.progressSince.get(job.id)} now={now} onNavigate={() => setOpen(false)} />
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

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

function JobRow({ job, since, now, onNavigate }: { job: ShellJob; since: number | undefined; now: number; onNavigate: () => void }): ReactElement {
  const stall = stallNotice(job, since, now);
  let notice: ReactElement | null = null;
  if (job.cancel !== undefined && currentEdition() === 'desktop') {
    notice = <CancelRow label={stall?.label ?? null} title={job.title} jobId={job.cancel.jobId} kind={job.cancel.kind} />;
  } else if (stall !== null) {
    notice = <StallHint label={stall.label} />;
  }
  return (
    <>
      <JobLink job={job} onNavigate={onNavigate} />
      {notice}
    </>
  );
}

function StallHint({ label }: { label: string }): ReactElement {
  return (
    <div className="flex flex-col gap-1.5 px-3.5 pb-3 text-meta" role="status">
      <span className="text-warning">{label}</span>
      <span className="text-fg-2">Para pararlo, cierra y abre Studio; el render quedará como interrumpido.</span>
    </div>
  );
}

function CancelRow({ label, title, jobId, kind }: { label: string | null; title: string; jobId: string; kind?: 'job' | 'stream' }): ReactElement {
  const [state, setState] = useState<'idle' | 'cancelling' | 'failed'>('idle');
  const [error, setError] = useState('');
  const cancel = async (): Promise<void> => {
    setState('cancelling');
    try {
      await (kind === 'stream' ? cancelStream(jobId) : cancelJob(jobId));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Studio no respondió');
      setState('failed');
    }
  };
  return (
    <div className="flex flex-col gap-1.5 px-3.5 pb-3 text-meta" role="status">
      <span className="flex items-center justify-between gap-2.5">
        {label === null ? null : <span className="text-warning">{label}</span>}
        <Button type="button" size="sm" variant="outline" aria-label={`${state === 'cancelling' ? 'Cancelando' : 'Cancelar'} ${title}`} className="ml-auto" disabled={state === 'cancelling'} onClick={() => void cancel()}>
          {state === 'cancelling' ? 'Cancelando…' : 'Cancelar'}
        </Button>
      </span>
      {state === 'failed' ? (
        <span className="text-fg-2">No se pudo cancelar: {error}. Vuelve a pulsar Cancelar; si sigue igual, cierra y abre Studio.</span>
      ) : null}
    </div>
  );
}

function JobLink({ job, onNavigate }: { job: ShellJob; onNavigate: () => void }): ReactElement {
  const meta = STAGE_META[job.stage];
  const percent = job.progress === null ? null : captureProgressPercent(job.progress);
  return (
    <Link
      href={job.href}
      onClick={onNavigate}
      className="flex min-h-10 flex-col gap-1.5 px-3.5 py-3 transition-colors duration-(--dur-fast) ease-standard hover:bg-surface-5"
    >
      <span className="flex items-center justify-between gap-2.5">
        <span className="flex min-w-0 items-center gap-2 font-[family-name:var(--font-display)] text-label font-bold text-fg-1">
          <StageIndicator stage={job.stage} />
          <span className="truncate">{job.title}</span>
        </span>
        <span className={cn('shrink-0 text-meta tabular-nums', meta.tone)}>
          {pillTag(job)}
        </span>
      </span>
      <span className={cn('studio-bar', meta.tone)} aria-hidden>
        <BarFill stage={job.stage} percent={percent} />
      </span>
      <span className="text-meta text-fg-3">
        {jobSubtitle(job)}
      </span>
    </Link>
  );
}

function jobSubtitle(job: ShellJob): string {
  const { sub } = STAGE_META[job.stage];
  return job.stage === 'composing' ? job.progress?.stage ?? sub : sub;
}

function BarFill({ stage, percent }: { stage: ShellJobStage; percent: number | null }): ReactElement {
  if (stage === 'queued') return <span style={{ width: '0%' }} />;
  if (percent === null) return <span className="studio-indeterminate" />;
  return <span style={{ width: `${percent}%` }} />;
}

function StageIndicator({ stage }: { stage: ShellJobStage }): ReactElement {
  if (stage === 'recording') {
    return <span aria-hidden className="live-pulse size-2 shrink-0 rounded-full bg-stream" />;
  }
  if (stage === 'queued') {
    return <span aria-hidden className="size-2 shrink-0 rounded-full border border-fg-3" />;
  }
  return <span aria-hidden className="studio-spinner text-fg-2" />;
}

function pillTag(job: ShellJob): string {
  const { tag } = STAGE_META[job.stage];
  if (job.progress === null) return tag;
  if (job.stage === 'recording') return `${tag} R${job.progress.done}/${job.progress.total}`;
  if (job.stage === 'composing') return `${tag} ${captureProgressPercent(job.progress)} %`;
  return tag;
}
