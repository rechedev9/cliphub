'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, Clapperboard, Film, Trash2 } from 'lucide-react';
import { streamsApi, type StreamJob } from '@/lib/api/streams';
import { streamSummaryHref } from '@/lib/clips/routes';
import {
  knownStreamKind,
  streamClipCount,
  streamCutMarks,
  streamJobShortCount,
  streamJobTag,
  streamProjectActions,
  type StreamJobTagTone,
} from '@/lib/streams/list';
import { streamMomentsLabel } from '@/lib/streams/groups';
import { formatStreamClock, streamSourceLabel } from '@/lib/streams/plan';
import { streamRenderProgressView } from '@/lib/streams/render-progress';
import { streamTitle } from '@/lib/streams/title';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { ProgressBar } from '@/components/ds/progress-bar';
import { Surface } from '@/components/ds/surface';
import { VideoPoster } from '@/components/videos/video-poster';
import { cn } from '@/lib/utils';

const TAG_TO_BADGE: Record<StreamJobTagTone, 'neutral' | 'brand' | 'success' | 'warning' | 'danger'> = {
  neutral: 'neutral',
  stream: 'brand',
  success: 'success',
  danger: 'danger',
};

export function StreamProjectCard({
  job,
  onOpen,
  onDelete,
}: {
  job: StreamJob;
  onOpen: () => void;
  onDelete: (jobId: string) => Promise<void>;
}): ReactNode {
  const [deleting, setDeleting] = useState(false);
  const tag = streamJobTag(job);
  const acquiring = job.status === 'acquiring';
  const marks = streamCutMarks(job);
  const duration = job.probe?.duration_seconds;
  const title = streamTitle(job);
  const kind = knownStreamKind(job);
  const origin = `${streamSourceLabel(job.source_url) ?? 'Archivo local'} · ${streamMomentsLabel(streamClipCount(job), streamJobShortCount(job))}`;
  let meta = origin;
  if (kind === 'vod') meta = `VOD completo · ${origin}`;
  if (kind === 'clip') meta = `Clip · ${origin}`;
  const actions = streamProjectActions(job);
  const actionLabel = actions.shortsLabel;
  const renderPercent = job.status === 'rendering' ? streamRenderProgressView(job.render_progress)?.percent : undefined;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(job.id);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Surface asChild level="z1" rim interactive className="flex min-w-0 flex-col overflow-hidden">
      <li>
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Abrir ${title}`}
          className={cn('flex w-full flex-col text-left', DS_FOCUS_RING)}
        >
          <span className="relative flex aspect-16/9 w-full items-center justify-center overflow-hidden bg-(--sp-surface-shell)">
            <VideoPoster
              posterUrl={undefined}
              videoUrl={duration && !acquiring ? streamsApi.sourceUrl(job.id) : undefined}
              fallback={<span className="grid size-full place-items-center"><Film aria-hidden className="size-7 text-(--sp-ink-3)" /></span>}
            />
            <span className="absolute top-2.5 left-2.5">
              <Badge tone={TAG_TO_BADGE[tag.tone]} pulse={tag.busy} dot={tag.busy} size="sm">
                {tag.label}
              </Badge>
            </span>
            {duration !== undefined && duration > 0 ? (
              <span className="absolute top-2.5 right-2.5 rounded-[var(--sp-radius-control)] bg-(--sp-canvas)/85 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-(--sp-ink-1)">
                {formatStreamClock(duration)}
              </span>
            ) : null}
            {marks !== null ? (
              <span aria-hidden className="absolute inset-x-2.5 bottom-2.5 h-1.5 rounded-full bg-(--sp-canvas)/80">
                {marks.map((mark) => (
                  <span
                    key={mark.id}
                    className="absolute inset-y-0 min-w-1 rounded-sm bg-(--sp-brand-pulse)"
                    style={{ left: `${mark.leftPercent}%`, width: `${mark.widthPercent}%` }}
                  />
                ))}
              </span>
            ) : null}
          </span>
          <span className="flex w-full min-w-0 flex-col gap-1 px-4 pt-3.5">
            <span className="truncate font-display text-sm font-semibold text-(--sp-ink-1)" title={title}>
              {title}
            </span>
            <span className="truncate text-xs text-(--sp-ink-3)" title={meta}>
              {meta}
            </span>
          </span>
        </button>

        <div className="mt-auto flex flex-col gap-3 px-4 pt-3 pb-4">
          {acquiring || job.status === 'rendering' ? (
            <ProgressBar
              aria-label="Progreso"
              tone="brand"
              size="sm"
              value={renderPercent ?? null}
              indeterminate={renderPercent === undefined}
            />
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onOpen} aria-label={`${actionLabel}: ${title}`}>
                {actionLabel}
                <ArrowRight aria-hidden />
              </Button>
              {actions.summary ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={streamSummaryHref(job.id)} aria-label={`Hacer resumen: ${title}`}>
                    <Clapperboard aria-hidden />
                    Hacer resumen
                  </Link>
                </Button>
              ) : null}
            </div>

            <ConfirmDialog
              title="Eliminar proyecto de stream"
              description={`Se borrará «${title}» y todos sus Shorts en este PC. Esta acción no se puede deshacer.`}
              confirmLabel="Eliminar"
              pendingLabel="Eliminando..."
              tone="destructive"
              onConfirm={handleConfirmDelete}
              trigger={
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Eliminar ${title}`} disabled={deleting}>
                  <Trash2 aria-hidden />
                </Button>
              }
            />
          </div>
        </div>
      </li>
    </Surface>
  );
}
