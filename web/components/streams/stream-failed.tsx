'use client';

import { type ReactNode } from 'react';
import Link from 'next/link';
import { streamPlaybackItem } from '@/lib/api/playback';
import { type StreamJob } from '@/lib/api/streams';
import { parseFailureReason } from '@/lib/api/failure-reason';
import { RESULTS_HREF } from '@/lib/clips/routes';
import { Button } from '@/components/ds/button';
import { StreamPhone, StreamPhones } from '@/components/streams/stream-phone';

export function StreamFailed({
  job,
  reason,
  error,
  retrying,
  onRetry,
  onEdit,
}: {
  job: StreamJob;
  reason: string | null;
  error: string | null;
  retrying: boolean;
  onRetry: () => void;
  onEdit: () => void;
}): ReactNode {
  const cancelled = reason !== null && parseFailureReason(reason).kind === 'cancelled';
  const previous = (job.rendered_outputs ?? []).flatMap((output) => {
    const item = streamPlaybackItem(job, output);
    return item === null ? [] : [{ output, item }];
  });
  let message = 'Tus momentos y ajustes siguen guardados. Puedes volver a intentarlo.';
  if (previous.length > 0) message = 'Los vídeos anteriores siguen disponibles. Puedes volver a intentarlo.';

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-5 py-10 text-center">
      <h1 className="text-2xl font-semibold text-(--sp-ink-1)">
        {cancelled ? 'Has cancelado la creación' : 'No se han podido crear los Shorts'}
      </h1>
      <p role="alert" className="text-sm text-(--sp-ink-2)">{error ?? message}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button type="button" variant="primary" loading={retrying} onClick={onRetry}>
          Reintentar
        </Button>
        <Button type="button" variant="secondary" onClick={onEdit}>
          Cambiar algo
        </Button>
        <Button asChild variant="ghost">
          <Link href={RESULTS_HREF}>Ir a Mis vídeos</Link>
        </Button>
      </div>
      {previous.length > 0 ? (
        <StreamPhones>
          {previous.map(({ output, item }) => (
            <StreamPhone
              key={item.id}
              landscape={output.aspect_ratio === '16:9'}
              screen={
                <video
                  aria-label={item.title}
                  controls
                  playsInline
                  preload="metadata"
                  src={item.playbackUrl}
                  className="size-full object-contain"
                />
              }
            >
              <p className="truncate text-xs text-(--sp-ink-2)">{item.title}</p>
            </StreamPhone>
          ))}
        </StreamPhones>
      ) : null}
      {reason !== null && !cancelled ? (
        <details className="max-w-xl rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3 text-xs text-(--sp-ink-3)">
          <summary className="cursor-pointer select-none font-medium text-(--sp-ink-2)">Detalle técnico</summary>
          <p className="mt-2 max-h-48 overflow-y-auto break-words text-left font-mono">{reason}</p>
        </details>
      ) : null}
    </div>
  );
}
