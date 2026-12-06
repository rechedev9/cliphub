'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, Play } from 'lucide-react';
import { streamsApi, type StreamEditPlan, type StreamJob, type StreamRenderState } from '@/lib/api/streams';
import { PLAYBACK_REVIEW, streamPlaybackItem, type MediaPlaybackItem } from '@/lib/api/playback';
import { openYouTubeStudio } from '@/lib/publish-actions';
import { formatStreamClock } from '@/lib/streams/plan';
import { Button } from '@/components/ds/button';
import { VideoPlayerDialog } from '@/components/videos/video-player-dialog';

export function StreamRenderResults({
  renderState,
  job,
  renderedPlan,
  stale,
  selectedClipId,
  onSelect,
  onPreviewOpenChange,
}: {
  renderState: StreamRenderState | null;
  job: StreamJob;
  renderedPlan: StreamEditPlan;
  stale: boolean;
  selectedClipId?: string;
  onSelect: (clipId: string) => void;
  onPreviewOpenChange?: (open: boolean) => void;
}): ReactNode {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const onPreviewOpenChangeRef = useRef(onPreviewOpenChange);
  onPreviewOpenChangeRef.current = onPreviewOpenChange;

  const playbackEntries = renderState
    ? (job.rendered_outputs ?? [])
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
        .filter((entry): entry is { clipId: string; item: MediaPlaybackItem } => entry.item !== null)
    : [];
  const playbackItems = playbackEntries.map((entry) => entry.item);
  const playbackByClip = new Map(playbackEntries.map((entry) => [entry.clipId, entry.item]));
  const activeIndex = playbackItems.findIndex((item) => item.id === activeId);
  const activeItem = activeIndex >= 0 ? playbackItems[activeIndex] : playbackItems[0] ?? null;
  const previewOpen = playerOpen && activeItem !== null;

  useEffect(() => {
    onPreviewOpenChangeRef.current?.(previewOpen);
  }, [previewOpen]);

  useEffect(() => {
    return () => {
      onPreviewOpenChangeRef.current?.(false);
    };
  }, []);

  if (!renderState) return null;
  const videos = renderState.videos ?? [];
  const empty = videos.length === 0;
  let message = '';
  if (empty) message = 'No se generó ningún vídeo. Vuelve a exportar para intentarlo de nuevo.';
  else if (stale) message = 'Hay cambios sin exportar. Exporta de nuevo para aplicarlos.';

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
      <VideoPlayerDialog
        items={playbackItems}
        activeId={activeItem?.id ?? null}
        open={previewOpen}
        onActiveChange={setActiveId}
        onOpenChange={setPlayerOpen}
        returnFocus={returnFocus}
      />
    </div>
  );
}
