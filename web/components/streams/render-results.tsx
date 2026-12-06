'use client';

import { useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, CircleCheck, Play } from 'lucide-react';
import { streamsApi, type StreamEditPlan, type StreamJob, type StreamRenderState } from '@/lib/api/streams';
import { PLAYBACK_REVIEW, streamPlaybackItem, type MediaPlaybackItem } from '@/lib/api/playback';
import { openYouTubeStudio } from '@/lib/publish-actions';
import { formatStreamClock } from '@/lib/streams/plan';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ds/dialog';

export function StreamRenderResults({
  renderState,
  job,
  renderedPlan,
  stale,
  selectedClipId,
  onSelect,
}: {
  renderState: StreamRenderState | null;
  job: StreamJob;
  renderedPlan: StreamEditPlan;
  stale: boolean;
  selectedClipId?: string;
  onSelect: (clipId: string) => void;
}): ReactNode {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  if (!renderState) return null;
  const videos = renderState.videos ?? [];
  const empty = videos.length === 0;
  let message = '';
  if (empty) message = 'No se generó ningún vídeo. Vuelve a exportar para intentarlo de nuevo.';
  else if (stale) message = 'Hay cambios sin exportar. Exporta de nuevo para aplicarlos.';
  const playbackEntries = (job.rendered_outputs ?? [])
    .filter((output) => output.variant === renderedPlan.variant)
    .map((output) => {
      const item = streamPlaybackItem(job, output);
      if (item === null) return { clipId: output.clip_id, item };
      const review = stale ? PLAYBACK_REVIEW.stale : item.review;
      return {
        clipId: output.clip_id,
        item: { ...item, review, warnings: Array.from(new Set([...item.warnings, ...(renderState.warnings ?? [])])) },
      };
    })
    .filter((entry): entry is { clipId: string; item: MediaPlaybackItem } => entry.item !== null);
  const playbackItems = playbackEntries.map((entry) => entry.item);
  const playbackByClip = new Map(playbackEntries.map((entry) => [entry.clipId, entry.item]));
  const activeIndex = playbackItems.findIndex((item) => item.id === activeId);
  const activeItem = activeIndex >= 0 ? playbackItems[activeIndex] : playbackItems[0] ?? null;

  return (
    <div className="flex flex-col gap-4">
      {empty || stale ? (
        <p className="text-xs text-(--sp-warning)">{message}</p>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-(--sp-success)">
            <CircleCheck aria-hidden className="size-4 shrink-0" />
            Tus Shorts están listos.
          </p>
          <p className="text-xs text-(--sp-ink-2)">Descárgalos con «Descargar MP4» o encuéntralos cuando quieras en Mis vídeos.</p>
        </div>
      )}
      {renderState.warnings?.map((warning, i) => (
        <p key={i} className="text-xs text-(--sp-warning)">
          {warning}
        </p>
      ))}
      <ul className="flex flex-col gap-2.5">
        {videos.map((v, index) => {
          const label = v.title || `Short ${index + 1}`;
          const playback = playbackByClip.get(v.clip_id);
          const isSelected = selectedClipId === v.clip_id;
          return (
            <li
              key={v.clip_id}
              className="flex flex-col gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3"
            >
              <Button
                variant={isSelected ? 'primary' : 'ghost'}
                aria-pressed={isSelected}
                className="h-auto w-full justify-start whitespace-normal py-1.5 text-left"
                onClick={() => onSelect(v.clip_id)}
              >
                {label} · {formatStreamClock(v.duration_seconds ?? 0)}
              </Button>
              {playback ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={(event) => {
                    setActiveId(playback.id);
                    setReturnFocus(event.currentTarget);
                    setPlayerOpen(true);
                  }}
                >
                  <Play aria-hidden /> Reproducir
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {!empty ? (
        <div className="border-t border-(--sp-hairline) pt-3">
          <Button variant="secondary" size="sm" disabled={stale} onClick={openYouTubeStudio}>
            Abrir YouTube Studio
          </Button>
          <p className="mt-2 text-xs text-(--sp-ink-3)">Descarga el MP4 y súbelo desde tu cuenta de YouTube.</p>
        </div>
      ) : null}
      {renderState.delivery?.length ? (
        <details className="rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3">
          <summary className="cursor-pointer select-none text-xs font-medium text-(--sp-ink-2)">
            Archivos adicionales
          </summary>
          <div className="mt-3 flex flex-wrap gap-2">
            {renderState.delivery
              .filter((a) => !a.name.endsWith('.mp4'))
              .map((a) => (
                <Button key={a.name} asChild={!stale} variant="secondary" size="sm" disabled={stale}>
                  {stale ? (
                    a.name
                  ) : (
                    <a href={streamsApi.deliveryUrl(job.id, renderedPlan.variant, a.name)} download={a.name}>
                      {a.name}
                    </a>
                  )}
                </Button>
              ))}
          </div>
        </details>
      ) : null}
      <Dialog
        open={playerOpen && activeItem !== null}
        onOpenChange={(nextOpen) => {
          setPlayerOpen(nextOpen);
          if (!nextOpen) returnFocus?.focus();
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="truncate">{activeItem?.title ?? 'Vista previa'}</DialogTitle>
              {activeItem?.review === PLAYBACK_REVIEW.stale ? (
                <Badge tone="warning" size="sm">
                  Desactualizado
                </Badge>
              ) : null}
            </div>
          </DialogHeader>
          {activeItem ? (
            <div className="flex flex-col gap-3">
              <div className="mx-auto w-full max-w-xs overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-black">
                <video
                  key={activeItem.playbackUrl}
                  src={activeItem.playbackUrl}
                  poster={activeItem.posterUrl}
                  controls
                  autoPlay
                  playsInline
                  className="aspect-9/16 w-full bg-black object-contain"
                />
              </div>
              {activeItem.warnings.length > 0 ? (
                <ul className="flex flex-col gap-1 text-xs text-(--sp-warning)">
                  {activeItem.warnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {playbackItems.length > 1 ? (
                <div className="flex items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={activeIndex <= 0}
                    onClick={() => setActiveId(playbackItems[Math.max(0, activeIndex - 1)]?.id ?? null)}
                  >
                    <ChevronLeft aria-hidden /> Anterior
                  </Button>
                  <span className="text-xs tabular-nums text-(--sp-ink-3)">
                    {activeIndex + 1} / {playbackItems.length}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={activeIndex >= playbackItems.length - 1}
                    onClick={() => setActiveId(playbackItems[Math.min(playbackItems.length - 1, activeIndex + 1)]?.id ?? null)}
                  >
                    Siguiente <ChevronRight aria-hidden />
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
