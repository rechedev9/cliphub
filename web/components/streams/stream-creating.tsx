'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Check, Film } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { streamVariantMeta, type StreamEditPlan, type StreamRenderState } from '@/lib/api/streams';
import { cancelStream } from '@/lib/api/cancel-job';
import { RESULTS_HREF } from '@/lib/clips/routes';
import { toStudioApiError } from '@/lib/studio-query/api-error';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { STREAM_CREATING_STEPS, streamCreatingStep } from '@/lib/streams/create';
import { streamPlanShorts } from '@/lib/streams/groups';
import { formatStreamClock } from '@/lib/streams/plan';
import { streamRenderProgressView } from '@/lib/streams/render-progress';
import { CreatingSteps } from '@/components/creating/creating-steps';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { ProgressBar } from '@/components/ds/progress-bar';
import { StreamPhone, StreamPhones } from '@/components/streams/stream-phone';

export function StreamCreating({
  jobId,
  plan,
  renderState,
}: {
  jobId: string;
  plan: StreamEditPlan;
  renderState: StreamRenderState | null;
}): ReactNode {
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shorts = streamPlanShorts(plan);
  const { landscape } = streamVariantMeta(plan.variant);
  const queued = renderState === null || renderState.status === 'queued';
  const progress = queued ? null : streamRenderProgressView(renderState?.render_progress);
  let title = shorts.length === 1 ? 'Creando tu Short' : 'Creando tus Shorts';
  if (landscape) title = 'Creando tu vídeo';
  const help = queued
    ? 'En cola: empezará cuando termine el trabajo que Studio tiene en marcha.'
    : 'Studio está cortando el stream y montando el vídeo.';

  const cancel = async (): Promise<void> => {
    setError(null);
    try {
      await cancelStream(jobId);
      await queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.renderState(jobId, plan.variant) });
    } catch (err) {
      setError(toStudioApiError(err, { lead: 'No se pudo cancelar.' }).message);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 py-6">
      <h1 className="text-center text-2xl font-semibold text-(--sp-ink-1)">{title}</h1>
      <div className="mx-auto w-full max-w-2xl">
        <CreatingSteps labels={STREAM_CREATING_STEPS} current={streamCreatingStep(renderState)} />
      </div>
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-3">
        <div className="flex w-full flex-col gap-2" role="status">
          <ProgressBar value={progress?.percent ?? 0} indeterminate={!queued && progress === null} tone="brand" label={title} />
          {progress !== null ? (
            <p className="text-center font-mono text-xs text-(--sp-ink-2) tabular-nums">
              {[progress.clipLabel, `${progress.percent} %`].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </div>
        <p className="text-center text-sm text-(--sp-ink-2)">{help}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button asChild variant="primary">
            <Link href={RESULTS_HREF}>Seguir en Mis vídeos</Link>
          </Button>
          <Button type="button" variant="ghost" onClick={() => setConfirm(true)}>
            Cancelar
          </Button>
        </div>
        {error !== null ? <p role="alert" className="text-center text-xs text-(--sp-danger)">{error}</p> : null}
      </div>
      <StreamPhones compact>
        {shorts.map((short, index) => (
          <StreamPhone
            key={short.id}
            landscape={landscape}
            compact
            screen={
              progress !== null && index < progress.clip - 1 ? (
                <Check aria-label="Montado" className="size-8 text-(--sp-success)" />
              ) : (
                <Film aria-hidden className="size-6 text-(--sp-ink-3)" />
              )
            }
          >
            <p className="truncate text-xs text-(--sp-ink-2)">{short.title}</p>
            <p className="text-[11px] tabular-nums text-(--sp-ink-3)">{formatStreamClock(short.durationSeconds)}</p>
          </StreamPhone>
        ))}
      </StreamPhones>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Cancelar la creación?"
        description="Tus momentos y los vídeos anteriores se conservan."
        confirmLabel="Cancelar la creación"
        pendingLabel="Cancelando…"
        onConfirm={cancel}
      />
    </div>
  );
}
