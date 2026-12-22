'use client';

import { type ReactNode } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { parseFailureReason } from '@/lib/api/failure-reason';
import type { Video } from '@/lib/api/types';
import { isHighlightsVideo } from '@/lib/clips/hub';
import { flowHref, ORPHAN_MATCH_SEGMENT, PRODUCE_FORMAT, produceHref, RESULTS_HREF, seriesHref, type ProduceFormat } from '@/lib/clips/routes';
import { useRetryVideoMutation } from '@/lib/studio-query/use-videos';
import { Button } from '@/components/ds/button';

export function CreatingFailure({
  video,
  format,
  seriesId,
}: {
  video: Video;
  format: ProduceFormat;
  seriesId: string | null;
}): ReactNode {
  const retryMutation = useRetryVideoMutation();
  const failure = parseFailureReason(video.failureReason, {
    fullDemo: format === PRODUCE_FORMAT.full && !isHighlightsVideo(video),
    fullDemoPlannerVersion: video.editConfig?.fullDemo?.document.planner_version,
  });
  const reopen =
    video.unrecoverable !== true && (failure.kind === 'pov-acquisition' || failure.kind === 'pov-verification');
  const pending = video.changePending === true;
  const cancelled = failure.kind === 'cancelled';
  const canRetry = !reopen && video.unrecoverable !== true && ((pending && video.failureReason === undefined) || failure.retryCanHelp);
  const restart = seriesId === null ? flowHref(format) : seriesHref(seriesId, format);
  let title = 'No se ha podido crear el vídeo';
  let message = failure.message;
  if (cancelled) {
    title = 'Has cancelado el vídeo';
    message = 'La demo está bien y puedes volver a intentarlo.';
  }
  if (pending) {
    title = 'El cambio todavía no está en el vídeo';
    if (video.failureReason === undefined) message = 'El vídeo sigue como estaba hasta que se grabe el cambio.';
  }

  const retry = (): void => {
    void retryMutation.mutateAsync(video.id).catch(() => toast.error('No se pudo reintentar', { description: video.title }));
  };

  let action: ReactNode = (
    <Button asChild variant="primary">
      <Link href={restart}>Crear otro</Link>
    </Button>
  );
  if (canRetry) {
    action = (
      <Button type="button" variant="primary" loading={retryMutation.isPending} onClick={retry}>
        Reintentar
      </Button>
    );
  } else if (reopen) {
    action = (
      <Button asChild variant="primary">
        <Link href={produceHref(video.jobId ?? ORPHAN_MATCH_SEGMENT, format, seriesId ?? undefined)}>Volver a preparar</Link>
      </Button>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 py-16 text-center">
      <h1 className="text-2xl font-semibold text-(--sp-ink-1)">{title}</h1>
      <p role="alert" className="text-sm text-(--sp-ink-2)">{message}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {action}
        <Button asChild variant="ghost">
          <Link href={RESULTS_HREF}>Ir a Mis vídeos</Link>
        </Button>
      </div>
    </div>
  );
}
