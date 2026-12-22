'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Download, ImageDown, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { PLAYBACK_REVIEW, type MediaPlaybackItem } from '@/lib/api/playback';
import { claimMediaPlayback } from '@/lib/media-playback-owner';
import { pictureDefectLines } from '@/lib/picture-defects';
import { downloadPublishMP4, downloadPublishThumbnail, publishThumbnailFileName } from '@/lib/publish-actions';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ds/dialog';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { AudioDefectList } from '@/components/videos/audio-defect-list';
import { toast } from 'sonner';

export type VideoPlayerDialogProps = {
  items: readonly MediaPlaybackItem[];
  activeId: string | null;
  open: boolean;
  onActiveChange?: (id: string) => void;
  onOpenChange: (open: boolean) => void;
  returnFocus?: HTMLElement | null;
};

export function VideoPlayerDialog({
  items,
  activeId,
  open,
  onActiveChange,
  onOpenChange,
  returnFocus,
}: VideoPlayerDialogProps): ReactNode {
  const videoRef = useRef<HTMLVideoElement>(null);
  const owner = useRef<object>({});
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState(false);

  const activeIndex = useMemo(() => items.findIndex((candidate) => candidate.id === activeId), [activeId, items]);
  const item = activeIndex >= 0 ? items[activeIndex] : undefined;

  useEffect(() => {
    setError(false);
    setPlaying(false);
  }, [activeId, open]);

  useEffect(() => {
    const video = videoRef.current;
    if (!open || video === null) return undefined;
    video.muted = muted;
    const release = claimMediaPlayback(owner.current, () => video.pause());
    let live = true;
    void video.play().then(() => {
      if (live) setPlaying(true);
    }).catch(() => {
      if (live) setPlaying(false);
    });
    return () => {
      live = false;
      release();
    };
  }, [open, item?.playbackUrl, muted]);

  const move = (delta: -1 | 1): void => {
    const candidate = items[activeIndex + delta];
    if (candidate !== undefined) onActiveChange?.(candidate.id);
  };

  const togglePlayback = (): void => {
    const video = videoRef.current;
    if (video === null) return;
    if (video.paused) {
      void video.play().catch(() => setError(true));
    } else {
      video.pause();
    }
  };

  const toggleMuted = (): void => {
    const video = videoRef.current;
    const next = !muted;
    setMuted(next);
    if (video !== null) video.muted = next;
  };

  if (!open || item === undefined) return null;

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < items.length - 1;
  const isVertical = item.format === '9:16';
  const pictureDefects = pictureDefectLines(item.warnings);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={isVertical ? 'sm:max-w-md' : 'sm:max-w-4xl'}
        onCloseAutoFocus={(event) => {
          if (returnFocus) {
            event.preventDefault();
            returnFocus.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="truncate">{item.title}</DialogTitle>
            {item.review === PLAYBACK_REVIEW.stale ? (
              <Badge tone="warning">Desactualizado</Badge>
            ) : null}
          </div>
          <DialogDescription>
            {isVertical ? 'Short vertical 9:16' : 'Vídeo horizontal 16:9'}
            {items.length > 1 ? ` · ${activeIndex + 1} de ${items.length}` : ''}
          </DialogDescription>
        </DialogHeader>

        <StageMonitor
          aspect={isVertical ? '9:16' : '16:9'}
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button type="button" variant="secondary" size="sm" onClick={togglePlayback}>
                  {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                  {playing ? 'Pausar' : 'Reproducir'}
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={muted ? 'Activar sonido' : 'Silenciar'} onClick={toggleMuted}>
                  {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
                </Button>
                {items.length > 1 ? (
                  <>
                    <Button type="button" variant="ghost" size="icon-sm" disabled={!hasPrev} aria-label="Anterior" onClick={() => move(-1)}>
                      <ChevronLeft aria-hidden />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" disabled={!hasNext} aria-label="Siguiente" onClick={() => move(1)}>
                      <ChevronRight aria-hidden />
                    </Button>
                  </>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                {item.thumbnailDownloadUrl ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    title="Descargar miniatura 1280×720"
                    onClick={() => {
                      const url = item.thumbnailDownloadUrl;
                      if (!url) return;
                      downloadPublishThumbnail({ url, title: item.title });
                      toast('Descargando miniatura', { description: `${publishThumbnailFileName(item.title)} (1280×720)` });
                    }}
                  >
                    <ImageDown aria-hidden />
                    Miniatura
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    downloadPublishMP4({ url: item.playbackUrl, title: item.title });
                    toast('Descargando MP4', { description: item.title });
                  }}
                >
                  <Download aria-hidden />
                  MP4
                </Button>
              </div>
            </div>
          }
        >
          {error ? (
            <div className="grid size-full min-h-48 place-items-center p-6 text-center text-[13px] text-(--sp-ink-2)">
              No se pudo reproducir el archivo MP4 en este momento.
            </div>
          ) : (
            <video
              key={item.playbackUrl}
              ref={videoRef}
              src={item.playbackUrl}
              poster={item.posterUrl}
              controls
              playsInline
              preload="metadata"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onError={() => setError(true)}
              className="size-full object-contain"
            />
          )}
        </StageMonitor>

        <AudioDefectList warnings={item.warnings} />
        {pictureDefects.length > 0 ? (
          <ul className="flex max-h-32 list-disc flex-col gap-1 overflow-y-auto pl-5 text-body-sm text-warning">
            {pictureDefects.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}
          </ul>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
