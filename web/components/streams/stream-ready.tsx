'use client';

import { type ReactNode } from 'react';
import Link from 'next/link';
import { FolderOpen, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { streamsApi, streamVariantMeta, type StreamEditPlan, type StreamJob, type StreamRenderState } from '@/lib/api/streams';
import { STREAMS_HREF } from '@/lib/clips/routes';
import { renderVideoFile } from '@/lib/clips/video-file';
import { openYouTubeStudio } from '@/lib/publish-actions';
import { useRevealStorageFileMutation } from '@/lib/studio-query/use-storage';
import { formatStreamClock } from '@/lib/streams/plan';
import { Button } from '@/components/ds/button';
import { StreamPhone, StreamPhones } from '@/components/streams/stream-phone';
import { StreamSaveButton } from '@/components/streams/stream-save-button';

export function StreamReady({
  job,
  renderedPlan,
  renderState,
  onEdit,
}: {
  job: StreamJob;
  renderedPlan: StreamEditPlan;
  renderState: StreamRenderState;
  onEdit: () => void;
}): ReactNode {
  const revealMutation = useRevealStorageFileMutation();
  const { variant } = renderedPlan;
  const { landscape } = streamVariantMeta(variant);
  const videos = renderState.videos ?? [];
  const delivery = (renderState.delivery ?? []).filter((artifact) => !artifact.name.endsWith('.mp4'));
  let title = videos.length === 1 ? '¡Tu Short está listo!' : '¡Tus Shorts están listos!';
  if (landscape) title = '¡Tu vídeo está listo!';

  const reveal = async (clipId: string): Promise<void> => {
    const output = job.rendered_outputs?.find((entry) => entry.variant === variant && entry.clip_id === clipId);
    try {
      const files = await api.listStorageFiles();
      const file = renderVideoFile(files.videos, {
        jobId: job.id,
        variant,
        artifactName: output?.artifact_name ?? `${clipId}.mp4`,
        revision: output?.artifact_revision ?? '',
      });
      if (file === undefined) {
        toast.error('No se encontró el MP4 en este PC.');
        return;
      }
      await revealMutation.mutateAsync(file.path);
    } catch {
      toast.error('No se pudo abrir la carpeta del vídeo.');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-6 py-6">
      <h1 className="text-center text-2xl font-semibold text-(--sp-ink-1)">{title}</h1>
      {renderState.warnings?.map((warning) => (
        <p key={warning} className="text-center text-xs text-(--sp-warning)">{warning}</p>
      ))}
      <StreamPhones>
        {videos.map((video, index) => {
          const label = video.title || `Short ${index + 1}`;
          return (
            <StreamPhone
              key={video.clip_id}
              landscape={landscape}
              screen={
                <video
                  aria-label={label}
                  controls
                  playsInline
                  preload="metadata"
                  src={streamsApi.videoUrl(job.id, variant, video.clip_id, renderedPlan.updated_at)}
                  className="size-full object-contain"
                />
              }
            >
              <p className="truncate text-xs text-(--sp-ink-2)">
                {label} · {formatStreamClock(video.duration_seconds ?? 0)}
              </p>
              <Button type="button" variant="primary" size="sm" onClick={openYouTubeStudio}>
                <UploadCloud aria-hidden />
                Publicar
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => void reveal(video.clip_id)}>
                <FolderOpen aria-hidden />
                Abrir carpeta
              </Button>
              <StreamSaveButton
                jobId={job.id}
                variant={variant}
                revision={renderedPlan.updated_at}
                clipId={video.clip_id}
                title={label}
              />
            </StreamPhone>
          );
        })}
      </StreamPhones>
      <p className="text-center text-xs text-(--sp-ink-3)">Publicar abre YouTube Studio: sube allí el MP4 de la carpeta.</p>
      {delivery.length ? (
        <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
          <summary className="cursor-pointer select-none text-xs font-medium text-(--sp-ink-2)">Archivos adicionales</summary>
          <div className="mt-3 flex flex-wrap gap-2">
            {delivery.map((artifact) => (
              <Button key={artifact.name} asChild variant="secondary" size="sm">
                <a href={streamsApi.deliveryUrl(job.id, variant, artifact.name)} download={artifact.name}>
                  {artifact.name}
                </a>
              </Button>
            ))}
          </div>
        </details>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button type="button" variant="secondary" onClick={onEdit}>
          Cambiar algo
        </Button>
        <Button asChild variant="ghost">
          <Link href={STREAMS_HREF}>Crear otro</Link>
        </Button>
      </div>
    </div>
  );
}
