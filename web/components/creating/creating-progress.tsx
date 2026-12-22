'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { isLote } from '@/lib/api/auto-shorts';
import type { Video } from '@/lib/api/types';
import { captureProgressPercent } from '@/lib/capture-progress';
import { isHighlightsVideo, OUTPUT_TYPE, outputType } from '@/lib/clips/hub';
import { RESULTS_HREF } from '@/lib/clips/routes';
import {
  cancelNeedsConfirm,
  CREATING_STEPS,
  creatingStep,
  recallCreatingPlan,
  sharesDemoWork,
  type CreatingPlan,
} from '@/lib/produce/creating';
import { toStudioApiError } from '@/lib/studio-query/api-error';
import { useCancelJobMutation } from '@/lib/studio-query/use-demos';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { ProgressBar } from '@/components/ds/progress-bar';

function creatingTitle(video: Video): string {
  if (isLote(video)) return 'Creando tus Shorts';
  if (outputType(video) === OUTPUT_TYPE.short) return 'Creando tu Short';
  return isHighlightsVideo(video) ? 'Creando tu resumen' : 'Creando tu demo completa';
}

function creatingHelp(video: Video, plan: CreatingPlan | null): string {
  if (video.status === 'queued') return 'En cola: empezará cuando termine el trabajo que Studio tiene en marcha.';
  if (video.status === 'composing') return 'La grabación ha terminado y Studio está montando el vídeo.';
  if (plan?.capture === false) return 'Se montará con lo que ya está grabado, sin abrir CS2.';
  if (plan === null) return 'CS2 se abre a pantalla completa para grabar y esto tarda varios minutos.';
  return `CS2 se abre a pantalla completa para grabar y todo tarda unos ${plan.minutes} minutos.`;
}

function progressDetail(video: Video): string | null {
  const progress = video.captureProgress;
  if (progress === undefined) return null;
  if (isLote(video) && progress.shortsTotal !== undefined) {
    return `${progress.shortsDone ?? 0} de ${progress.shortsTotal} Shorts listos`;
  }
  if (video.status === 'composing') return progress.stage ?? null;
  return `${progress.done} de ${progress.total} grabadas`;
}

export function CreatingProgress({ video, videos }: { video: Video; videos: readonly Video[] }): ReactNode {
  const [plan] = useState(() => (typeof window === 'undefined' ? null : recallCreatingPlan(video.id)));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelMutation = useCancelJobMutation();
  const step = creatingStep(video.status);
  const percent = video.captureProgress === undefined ? null : captureProgressPercent(video.captureProgress);
  const detail = progressDetail(video);
  const cancellable = video.jobId !== undefined && !sharesDemoWork(video, videos);

  const cancel = async (): Promise<void> => {
    if (video.jobId === undefined) return;
    setError(null);
    try {
      await cancelMutation.mutateAsync(video.jobId);
    } catch (err) {
      setError(toStudioApiError(err, { lead: 'No se pudo cancelar.' }).message);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 py-10">
      <h1 className="text-center text-2xl font-semibold text-(--sp-ink-1)">{creatingTitle(video)}</h1>
      <ol className="grid grid-cols-3 gap-3">
        {CREATING_STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? 'step' : undefined}
            className={cn(
              'flex flex-col items-center gap-2 rounded-[var(--sp-radius-card)] border px-3 py-6',
              index === step ? 'border-(--sp-brand-pulse) text-(--sp-ink-1)' : 'border-(--sp-hairline) text-(--sp-ink-3)',
            )}
          >
            <span aria-hidden className="grid size-10 place-items-center rounded-full border border-current font-mono text-base">
              {index < step ? <Check className="size-5" /> : index + 1}
            </span>
            <span className="text-lg font-semibold">{label}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2" role="status">
        <ProgressBar
          value={video.status === 'queued' ? 0 : (percent ?? 0)}
          indeterminate={video.status !== 'queued' && percent === null}
          tone="brand"
          label={creatingTitle(video)}
        />
        <p className="min-h-4 text-center font-mono text-xs text-(--sp-ink-2) tabular-nums">{detail}</p>
      </div>
      <p className="text-center text-sm text-(--sp-ink-2)">{creatingHelp(video, plan)}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button asChild variant="primary">
          <Link href={RESULTS_HREF}>Seguir en Mis vídeos</Link>
        </Button>
        {cancellable ? (
          <Button
            type="button"
            variant="ghost"
            loading={cancelMutation.isPending}
            onClick={() => (cancelNeedsConfirm(video) ? setConfirm(true) : void cancel())}
          >
            Cancelar
          </Button>
        ) : null}
      </div>
      {error !== null ? <p role="alert" className="text-center text-xs text-(--sp-danger)">{error}</p> : null}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Cancelar este vídeo?"
        description="Se pierde lo que CS2 ya ha grabado para este vídeo."
        confirmLabel="Cancelar el vídeo"
        pendingLabel="Cancelando…"
        onConfirm={cancel}
      />
    </div>
  );
}
