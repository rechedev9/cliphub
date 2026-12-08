'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Download, ImageDown, Play } from 'lucide-react';
import { toast } from 'sonner';
import { autoShortsFiles, isLote, type AutoShortsFiles } from '@/lib/api/auto-shorts';
import { dataPlane } from '@/lib/api/dataplane';
import { apiFetch } from '@/lib/api/edition-fetch';
import { demoPlaybackItem } from '@/lib/api/playback';
import type { Video } from '@/lib/api/types';
import { downloadPublishMP4, downloadPublishThumbnail, publishThumbnailFileName } from '@/lib/publish-actions';
import { Button } from '@/components/ds/button';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';
import { VideoPlayerDialog } from '@/components/videos/video-player-dialog';

export type AutoShortsListView = { status: 'loading' } | { status: 'failed' } | ({ status: 'ready' } & AutoShortsFiles);

export function useAutoShortsFiles(video: Video | null): AutoShortsListView {
  const jobId = video?.jobId;
  const variant = video?.variant ?? 'viral-60-clean';
  const prefix = video?.reviewArtifactPrefix;
  const batch = video !== null && isLote(video) && video.status === 'ready';
  const [view, setView] = useState<AutoShortsListView>({ status: 'loading' });

  useEffect(() => {
    if (!batch || jobId === undefined) return;
    const controller = new AbortController();
    apiFetch(dataPlane().renderUrl(jobId, variant), { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`render ${response.status}`);
        setView({ status: 'ready', ...autoShortsFiles(await response.json(), { jobId, variant, artifactPrefix: prefix }) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setView({ status: 'failed' });
      });
    return () => controller.abort();
  }, [batch, jobId, variant, prefix]);

  return view;
}

export function AutoShortsList({ video, view }: { video: Video; view: AutoShortsListView }): ReactNode {
  const batch = isLote(video) && video.status === 'ready' && video.jobId !== undefined;
  const [activeId, setActiveId] = useState<string | null>(null);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);

  if (!batch) return null;
  const files = view.status === 'ready' ? view.files : [];
  const rows = files.map((file, index) => ({
    file,
    item: demoPlaybackItem({
      ...video,
      id: `${video.id}-${index + 1}`,
      title: `${video.title} · Short ${index + 1}`,
      downloadUrl: file.url,
      thumbnailUrl: undefined,
    }),
  }));
  const items = rows.flatMap((row) => (row.item ? [row.item] : []));

  return (
    <Surface level="z2" className="flex flex-col gap-3 p-4" aria-label="Shorts de Auto-Shorts">
      <SectionHeader title="Shorts de este lote" count={files.length > 0 ? files.length : undefined} />
      {view.status === 'loading' ? (
        <p role="status" className="text-[13px] text-(--sp-ink-2)">
          Cargando los Shorts…
        </p>
      ) : null}
      {view.status === 'failed' ? (
        <p role="alert" className="text-[13px] text-(--sp-ink-2)">
          No se pudo leer la lista de Shorts. Vuelve a abrir la página para reintentar.
        </p>
      ) : null}
      {view.status === 'ready' && view.replaced ? (
        <p className="text-[13px] text-(--sp-ink-2)">
          Después se creó otro vídeo con este estilo en la misma partida, así que Studio ya no guarda la lista de este lote. Descargar MP4 sigue dando el primer Short.
        </p>
      ) : null}
      {files.length > 0 ? (
        <ol className="flex flex-col gap-2">
          {rows.map(({ file, item }, index) => (
            <li key={file.name} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell) px-3 py-2">
              <span className="text-[13px] font-medium text-(--sp-ink-1)">Short {index + 1}</span>
              <div className="flex items-center gap-1.5">
                {item ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={(event) => {
                      setReturnFocus(event.currentTarget);
                      setActiveId(item.id);
                    }}
                  >
                    <Play aria-hidden />
                    Reproducir
                  </Button>
                ) : null}
                {item?.thumbnailDownloadUrl ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    title="Descargar miniatura 1280×720"
                    onClick={() => {
                      const url = item.thumbnailDownloadUrl;
                      if (!url) return;
                      downloadPublishThumbnail({ url, title: `${video.title} ${index + 1}` });
                      toast('Descargando miniatura', {
                        description: `${publishThumbnailFileName(`${video.title} ${index + 1}`)} (1280×720)`,
                      });
                    }}
                  >
                    <ImageDown aria-hidden />
                    Miniatura
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    downloadPublishMP4({ url: file.url, title: `${video.title} ${index + 1}` });
                    toast('Descargando MP4', { description: `Short ${index + 1} → Descargas` });
                  }}
                >
                  <Download aria-hidden />
                  MP4
                </Button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <VideoPlayerDialog
        items={items}
        activeId={activeId}
        open={activeId !== null}
        onActiveChange={setActiveId}
        onOpenChange={(open) => {
          if (!open) setActiveId(null);
        }}
        returnFocus={returnFocus}
      />
    </Surface>
  );
}
