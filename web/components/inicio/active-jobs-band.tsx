'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import { ArrowUpRight, Loader2, X } from 'lucide-react';
import { captureProgressPercent } from '@/lib/capture-progress';
import { timeAgo } from '@/lib/format';
import type { ShellJob, ShellJobStage } from '@/lib/shell-activity';
import { toStudioApiError } from '@/lib/studio-query/api-error';
import { useCancelJobMutation } from '@/lib/studio-query/use-demos';
import { useCancelStreamMutation } from '@/lib/studio-query/use-streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge, type BadgeProps } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ProgressBar } from '@/components/ds/progress-bar';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';

const STAGE_META: Record<
  ShellJobStage,
  {
    readonly label: string;
    readonly detail: string;
    readonly tone: NonNullable<BadgeProps['tone']>;
    readonly dot: boolean;
    readonly pulse: boolean;
  }
> = {
  recording: {
    label: 'Grabando',
    detail: 'CS2 + HLAE grabando en este PC',
    tone: 'brand',
    dot: true,
    pulse: true,
  },
  composing: {
    label: 'Renderizando',
    detail: 'Exportando vídeo final',
    tone: 'brand',
    dot: true,
    pulse: false,
  },
  acquiring: {
    label: 'Descargando',
    detail: 'Descargando vídeo de origen',
    tone: 'neutral',
    dot: true,
    pulse: false,
  },
  parsing: {
    label: 'Analizando demo',
    detail: 'Leyendo rondas y jugadas de la partida',
    tone: 'neutral',
    dot: true,
    pulse: false,
  },
  queued: {
    label: 'En cola',
    detail: 'Esperando turno en el servicio local',
    tone: 'neutral',
    dot: false,
    pulse: false,
  },
};

function jobProgressLabel(job: ShellJob): string {
  const meta = STAGE_META[job.stage];
  if (job.progress === null) return meta.label;
  if (job.stage === 'recording') {
    return `Grabando · R${job.progress.done}/${job.progress.total}`;
  }
  if (job.stage === 'composing') {
    return `Renderizando · ${captureProgressPercent(job.progress)} %`;
  }
  return meta.label;
}

function ActiveJobRow({ job }: { readonly job: ShellJob }): ReactElement {
  const cancelJobMutation = useCancelJobMutation();
  const cancelStreamMutation = useCancelStreamMutation();
  const [cancelError, setCancelError] = useState<string | null>(null);

  const meta = STAGE_META[job.stage];
  const percent = job.progress === null ? null : captureProgressPercent(job.progress);
  const subtitle = job.stage === 'composing' ? (job.progress?.stage ?? meta.detail) : meta.detail;
  const cancelling = cancelJobMutation.isPending || cancelStreamMutation.isPending;

  const handleCancel = async (): Promise<void> => {
    if (job.cancel === undefined) return;
    setCancelError(null);
    try {
      if (job.cancel.kind === 'stream') {
        await cancelStreamMutation.mutateAsync(job.cancel.jobId);
      } else {
        await cancelJobMutation.mutateAsync(job.cancel.jobId);
      }
    } catch (error) {
      setCancelError(toStudioApiError(error, { lead: 'No se pudo cancelar este trabajo.' }).message);
    }
  };

  return (
    <Surface level="z2" className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={meta.tone} dot={meta.dot} pulse={meta.pulse} mono={job.progress !== null}>
              {jobProgressLabel(job)}
            </Badge>
            <h3 className="truncate text-[14px] font-semibold text-(--sp-ink-1)">{job.title}</h3>
          </div>
          <p className="text-xs text-(--sp-ink-2)">
            {subtitle}
            {job.startedAt > 0 ? ` · ${timeAgo(job.startedAt)}` : ''}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {job.cancel !== undefined ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={cancelling}
              onClick={() => void handleCancel()}
            >
              {cancelling ? (
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : (
                <X aria-hidden className="size-3.5" />
              )}
              {cancelling ? 'Cancelando…' : 'Cancelar'}
            </Button>
          ) : null}
          <Button asChild variant="secondary" size="sm">
            <Link href={job.href}>
              Abrir
              <ArrowUpRight aria-hidden className="size-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      <ProgressBar
        size="sm"
        tone={job.stage === 'recording' || job.stage === 'composing' ? 'brand' : 'neutral'}
        indeterminate={job.stage !== 'queued' && percent === null}
        value={job.stage === 'queued' ? 0 : (percent ?? 0)}
        label={job.title}
      />

      {cancelError !== null ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          {cancelError}
        </p>
      ) : null}
    </Surface>
  );
}

export function ActiveJobsBand(): ReactElement | null {
  const activity = useStudioActivity();
  if (activity.jobs.length === 0) return null;

  return (
    <section aria-labelledby="inicio-active-jobs-heading" className="flex flex-col gap-3">
      <div id="inicio-active-jobs-heading">
        <SectionHeader
          title="En curso"
          count={activity.jobs.length}
          description={
            activity.captureActive
              ? 'Modo captura activo: las animaciones 3D se pausan para priorizar CS2.'
              : 'Capturas, renders y descargas en marcha en este PC.'
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {activity.jobs.map((job) => (
          <ActiveJobRow key={job.id} job={job} />
        ))}
      </div>
    </section>
  );
}
