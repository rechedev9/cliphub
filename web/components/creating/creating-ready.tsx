'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { FolderOpen, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { isLote } from '@/lib/api/auto-shorts';
import { demoPlaybackItem } from '@/lib/api/playback';
import type { Video } from '@/lib/api/types';
import { buildHubModel, isHighlightsVideo } from '@/lib/clips/hub';
import {
  flowHref,
  loteShortPublishHref,
  ORPHAN_MATCH_SEGMENT,
  PRODUCE_FORMAT,
  publishHref,
  seriesHref,
  type ProduceFormat,
} from '@/lib/clips/routes';
import { renderVideoFile } from '@/lib/clips/video-file';
import { useRevealStorageFileMutation } from '@/lib/studio-query/use-storage';
import { cn } from '@/lib/utils';
import { useLoteShorts } from '@/components/clips-hub/use-lote-shorts';
import { Button } from '@/components/ds/button';

function readyTitle(video: Video, format: ProduceFormat): string {
  if (isLote(video)) return '¡Tus Shorts están listos!';
  if (format === PRODUCE_FORMAT.short) return '¡Tu Short está listo!';
  return isHighlightsVideo(video) ? '¡Tu resumen está listo!' : '¡Tu demo completa está lista!';
}

export function CreatingReady({
  video,
  format,
  seriesId,
}: {
  video: Video;
  format: ProduceFormat;
  seriesId: string | null;
}): ReactNode {
  const lote = isLote(video);
  const clips = useMemo(() => buildHubModel([], [video]).clips, [video]);
  const read = useLoteShorts(lote ? clips : null);
  const shorts = read.lotes.get(video.id) ?? [];
  const [picked, setPicked] = useState(0);
  const short = shorts[picked];
  const missing = lote && short === undefined;
  const unread = missing && (read.lost || read.lotes.has(video.id));
  const item = demoPlaybackItem(short === undefined ? video : { ...video, downloadUrl: short.url, thumbnailUrl: undefined });
  const revealMutation = useRevealStorageFileMutation();
  const matchId = video.jobId ?? ORPHAN_MATCH_SEGMENT;
  const publish = short === undefined
    ? publishHref(matchId, video.id)
    : loteShortPublishHref({ matchId, clipId: video.id, short: short.name });

  const reveal = async (): Promise<void> => {
    try {
      const files = await api.listStorageFiles();
      const file = item === null ? undefined : renderVideoFile(files.videos, item);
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
    <div
      className={cn(
        'mx-auto grid w-full items-center gap-8 py-4',
        format === PRODUCE_FORMAT.short ? 'max-w-3xl grid-cols-[auto_minmax(0,1fr)]' : 'max-w-4xl grid-cols-1',
      )}
    >
      {item === null || missing ? (
        <div className="grid aspect-[9/16] h-[min(36rem,calc(100dvh-9rem))] place-items-center rounded-[var(--sp-radius-card)] bg-(--sp-surface-card) text-xs text-(--sp-ink-2)">
          {unread ? 'No se pudieron cargar los Shorts.' : 'Cargando el vídeo…'}
        </div>
      ) : (
        <video
          key={item.playbackUrl}
          controls
          playsInline
          src={item.playbackUrl}
          poster={item.posterUrl}
          className={cn(
            'rounded-[var(--sp-radius-card)] bg-black',
            format === PRODUCE_FORMAT.short
              ? 'aspect-[9/16] h-[min(36rem,calc(100dvh-9rem))]'
              : 'mx-auto aspect-video max-h-[calc(100dvh-18rem)] w-full',
          )}
        />
      )}
      <div className="flex min-w-0 flex-col items-start gap-4">
        <h1 className="text-2xl font-semibold text-(--sp-ink-1)">{readyTitle(video, format)}</h1>
        {lote && shorts.length > 0 ? (
          <div role="group" aria-label="Shorts del lote" className="flex flex-wrap gap-2">
            {shorts.map((entry, index) => (
              <Button
                key={entry.name}
                type="button"
                size="sm"
                variant={index === picked ? 'secondary' : 'ghost'}
                aria-pressed={index === picked}
                onClick={() => setPicked(index)}
              >
                {`Short ${index + 1}`}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {unread ? (
            <Button type="button" variant="primary" onClick={read.retry}>
              Reintentar
            </Button>
          ) : null}
          {video.publishable === false || missing ? null : (
            <Button asChild variant="primary">
              <Link href={publish}>
                <UploadCloud aria-hidden />
                Publicar
              </Link>
            </Button>
          )}
          {missing ? null : (
            <Button type="button" variant="secondary" loading={revealMutation.isPending} onClick={() => void reveal()}>
              <FolderOpen aria-hidden />
              Abrir carpeta
            </Button>
          )}
          <Button asChild variant="ghost">
            <Link href={seriesId === null ? flowHref(format) : seriesHref(seriesId, format)}>Crear otro</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
