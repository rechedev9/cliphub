'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, Film, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { parseFailureReason } from '@/lib/api/failure-reason';
import { prettifyMap } from '@/lib/api/map';
import { isHighlightsVideo, OUTPUT_STATE, OUTPUT_TYPE, outputLabel, outputTagLabel, type HubModel } from '@/lib/clips/hub';
import { CREATE_AGAIN_LABEL, videoKind, type StreamActivity } from '@/lib/clips/results';
import { ORPHAN_MATCH_SEGMENT, PRODUCE_FORMAT, produceHref } from '@/lib/clips/routes';
import { deleteErrorMessage } from '@/lib/delete-error';
import { useDeleteVideoMutation, useRetryVideoMutation } from '@/lib/studio-query/use-videos';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { ReelCover } from '@/components/brand/reel-cover';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { ProgressBar } from '@/components/ds/progress-bar';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';

type HubClip = HubModel['clips'][number];

const MAX_TICKS = 40;
const HEADING_ID = 'mis-videos-ahora';

export type NowSectionProps = {
  running: readonly HubClip[];
  queued: readonly HubClip[];
  failed: readonly HubClip[];
  streams: readonly StreamActivity[];
  onChange: () => void;
};

export function NowSection({ running, queued, failed, streams, onChange }: NowSectionProps): ReactNode {
  const [hero, ...otherRunning] = running;
  const sideCount = otherRunning.length + streams.length + queued.length + failed.length;
  if (hero === undefined && sideCount === 0) return null;

  return (
    <section aria-labelledby={HEADING_ID} className="flex flex-col gap-3">
      <SectionHeader
        title="En marcha"
        count={running.length + queued.length + streams.length + failed.length}
      />
      <div
        className={cn(
          'grid gap-4',
          hero !== undefined && sideCount > 0 && 'lg:grid-cols-[minmax(0,1.5fr)_minmax(18rem,1fr)]',
        )}
      >
        {hero === undefined ? (
          <h3 id={HEADING_ID} className="sr-only">Pendientes en este PC</h3>
        ) : (
          <NowHero clip={hero} onChange={onChange} />
        )}
        {sideCount > 0 ? (
          <ul className="flex flex-col gap-2.5">
            {otherRunning.map((clip) => (
              <SideRow key={clip.id} clip={clip} onChange={onChange} />
            ))}
            {streams.map((activity) => (
              <StreamRow key={activity.jobId} activity={activity} />
            ))}
            {[...queued, ...failed].map((clip) => (
              <SideRow key={clip.id} clip={clip} onChange={onChange} />
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

function clipDetail(clip: HubClip): string {
  const { video } = clip;
  const format = clip.type === OUTPUT_TYPE.short ? '9:16' : '16:9';
  return [prettifyMap(video.map), clip.match?.player ?? video.targetName, format].filter(Boolean).join(' · ');
}

function CreateAnotherButton({ clip }: { clip: HubClip }): ReactNode {
  const matchId = clip.match?.id;
  if (matchId === undefined) return null;
  const isShort = clip.type === OUTPUT_TYPE.short;
  return (
    <Button asChild size="sm" variant="ghost">
      <Link href={produceHref(matchId, isShort ? PRODUCE_FORMAT.short : PRODUCE_FORMAT.full)}>
        {CREATE_AGAIN_LABEL[videoKind(clip.video)]}
        <ArrowRight aria-hidden className="size-3.5" />
      </Link>
    </Button>
  );
}

function ActiveClipActions({ clip, onChange }: { clip: HubClip; onChange: () => void }): ReactNode {
  const { video } = clip;
  const matchId = clip.match?.id ?? ORPHAN_MATCH_SEGMENT;
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteMutation = useDeleteVideoMutation();
  const retryMutation = useRetryVideoMutation();

  const handleRetry = (): void => {
    void retryMutation
      .mutateAsync(video.id)
      .then(() => onChange())
      .catch(() => toast.error('No se pudo reintentar', { description: video.title }));
  };

  const handleDelete = async (): Promise<void> => {
    try {
      await deleteMutation.mutateAsync(video.id);
      toast('Vídeo borrado.');
      onChange();
    } catch (err) {
      toast.error(deleteErrorMessage(err));
    }
  };

  const failure =
    clip.state === OUTPUT_STATE.failed
      ? parseFailureReason(video.failureReason, {
          fullDemo: clip.type === OUTPUT_TYPE.full && !isHighlightsVideo(video),
          fullDemoPlannerVersion: video.editConfig?.fullDemo?.document.planner_version,
        })
      : null;

  const canRetry = clip.state === OUTPUT_STATE.failed && video.unrecoverable !== true && failure?.retryCanHelp === true;
  const showReopen =
    clip.state === OUTPUT_STATE.failed &&
    video.unrecoverable !== true &&
    (failure?.kind === 'pov-acquisition' || failure?.kind === 'pov-verification');

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <CreateAnotherButton clip={clip} />
      {showReopen ? (
        <Button asChild size="sm" variant="secondary">
          <Link href={produceHref(matchId, PRODUCE_FORMAT.full)}>Volver a preparar</Link>
        </Button>
      ) : null}
      {canRetry ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={retryMutation.isPending}
          onClick={handleRetry}
        >
          <RotateCcw aria-hidden />
          Reintentar
        </Button>
      ) : null}
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={`Borrar ${video.title}`}
        className="text-(--sp-ink-3) hover:text-(--sp-danger)"
        onClick={() => setDeleteOpen(true)}
      >
        <Trash2 aria-hidden />
      </Button>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="¿Borrar este vídeo?"
        description={
          <span className="break-words">
            <span className="font-medium text-(--sp-ink-1)">{video.title}</span> y su MP4 se borrarán de este PC. No se puede deshacer.
          </span>
        }
        confirmLabel="Borrar vídeo"
        pendingLabel="Borrando…"
        onConfirm={handleDelete}
      />
    </div>
  );
}

function NowHero({ clip, onChange }: { clip: HubClip; onChange: () => void }): ReactNode {
  const { video } = clip;
  const recording = clip.state === OUTPUT_STATE.rec;
  const stage = video.captureProgress?.stage;

  return (
    <Surface level="z3" className="flex h-full flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={recording ? 'brand' : 'neutral'} dot pulse={recording}>
          {recording ? 'Grabando en este PC' : 'Montando el vídeo'}
        </Badge>
        <div className="ml-auto">
          <ActiveClipActions clip={clip} onChange={onChange} />
        </div>
      </div>

      <div className="flex items-center gap-3.5">
        <RowThumbnail clip={clip} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 id={HEADING_ID} className="truncate text-[16px] font-semibold text-(--sp-ink-1)">
            {clip.title}
          </h3>
          <p className="text-[13px] text-(--sp-ink-2)">
            {outputLabel(video)} · {clipDetail(clip)}
            {stage === undefined ? null : ` · ${stage}`}
          </p>
        </div>
      </div>

      <HeroProgress clip={clip} />
    </Surface>
  );
}

function HeroProgress({ clip }: { clip: HubClip }): ReactNode {
  const { rounds } = clip;
  const recording = clip.state === OUTPUT_STATE.rec;
  if (recording && rounds !== null && rounds.total <= MAX_TICKS) {
    const unit = clip.type === OUTPUT_TYPE.full && !isHighlightsVideo(clip.video) ? 'Ronda' : 'Jugada';
    const label = `${unit} ${rounds.done} de ${rounds.total}`;
    return (
      <div className="flex flex-col gap-2">
        <div
          role="img"
          aria-label={`${label} grabada`}
          className="grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${rounds.total}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: rounds.total }, (_, index) => (
            <span
              key={index}
              className={cn(
                'h-2.5 rounded-[3px]',
                tickClass(index, rounds.done),
              )}
            />
          ))}
        </div>
        <span className="font-mono text-xs text-(--sp-ink-2) tabular-nums">{label}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <ProgressBar
        value={clip.percent ?? 0}
        indeterminate={clip.percent === null}
        tone={recording ? 'brand' : 'neutral'}
        label={outputTagLabel(clip)}
      />
      <span className="font-mono text-xs text-(--sp-ink-2) tabular-nums">{outputTagLabel(clip)}</span>
    </div>
  );
}

function tickClass(index: number, done: number): string {
  if (index < done) return 'bg-(--sp-brand-pulse)';
  return index === done ? 'bg-(--sp-brand-pulse)/45' : 'bg-(--sp-surface-card)';
}

function RowThumbnail({ clip }: { clip: HubClip }): ReactNode {
  const failed = clip.state === OUTPUT_STATE.failed;
  const knownMap = clip.video.map.trim() !== '' && clip.video.map !== 'Unknown';
  let media: ReactNode = <ReelCover seed={clip.video.id} plain />;
  if (clip.video.thumbnailUrl) {
    media = (
      <img
        src={clip.video.thumbnailUrl}
        alt=""
        loading="lazy"
        decoding="async"
        className="size-full object-cover"
      />
    );
  } else if (knownMap) {
    media = <MapCover map={clip.video.map} />;
  }
  return (
    <span aria-hidden className="grid h-12 w-[4.25rem] shrink-0 place-items-center">
      <span
        className={cn(
          'relative block overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)',
          clip.type === OUTPUT_TYPE.short ? 'h-12 w-[1.6875rem]' : 'h-[2.375rem] w-[4.25rem]',
        )}
      >
        {media}
        {failed ? (
          <span className="absolute inset-0 grid place-items-center bg-(--sp-danger)/80 text-white">
            <TriangleAlert className="size-4" />
          </span>
        ) : null}
      </span>
    </span>
  );
}

function SideRow({ clip, onChange }: { clip: HubClip; onChange: () => void }): ReactNode {
  const failed = clip.state === OUTPUT_STATE.failed;
  return (
    <li>
      <Surface
        level="z2"
        className={cn(
          'flex flex-wrap items-center gap-3 px-3.5 py-3',
          failed && 'border-(--sp-danger)/45',
        )}
      >
        <RowThumbnail clip={clip} />
        <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
          <span className="truncate text-[13px] font-semibold text-(--sp-ink-1)">{clip.title}</span>
          <SideRowMeta clip={clip} />
          <span className="truncate text-xs text-(--sp-ink-3)">{clipDetail(clip)}</span>
        </div>
        <div className="ml-auto">
          <ActiveClipActions clip={clip} onChange={onChange} />
        </div>
      </Surface>
    </li>
  );
}

function SideRowMeta({ clip }: { clip: HubClip }): ReactNode {
  if (clip.state === OUTPUT_STATE.failed) {
    const failure = parseFailureReason(clip.video.failureReason, {
      fullDemo: clip.type === OUTPUT_TYPE.full && !isHighlightsVideo(clip.video),
      fullDemoPlannerVersion: clip.video.editConfig?.fullDemo?.document.planner_version,
    });
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="danger">Falló</Badge>
        <span className="text-xs text-(--sp-danger)">{failure.message}</span>
      </div>
    );
  }
  if (clip.state === OUTPUT_STATE.queue) {
    return (
      <div className="flex items-center gap-2">
        <Badge tone="neutral" dot>En cola</Badge>
        <span className="truncate text-xs text-(--sp-ink-3)">{outputLabel(clip.video)}</span>
      </div>
    );
  }
  const recording = clip.state === OUTPUT_STATE.rec;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <Badge tone={recording ? 'brand' : 'neutral'} dot pulse={recording} mono>
          {outputTagLabel(clip)}
        </Badge>
        <span className="truncate text-xs text-(--sp-ink-3)">{outputLabel(clip.video)}</span>
      </div>
      <ProgressBar
        size="xs"
        value={clip.percent ?? 0}
        indeterminate={clip.percent === null}
        tone={recording ? 'brand' : 'neutral'}
      />
    </div>
  );
}

function streamActivityLabel(activity: StreamActivity): string {
  const parts = [activity.stage === 'download' ? 'Descargando' : 'Exportando'];
  if (activity.clipLabel !== null) parts.push(activity.clipLabel);
  if (activity.percent !== null) parts.push(`${activity.percent} %`);
  return parts.join(' · ');
}

function StreamRow({ activity }: { activity: StreamActivity }): ReactNode {
  const label = streamActivityLabel(activity);
  return (
    <li>
      <Surface level="z2" className="flex flex-wrap items-center gap-3 px-3.5 py-3">
        <span aria-hidden className="grid h-12 w-[4.25rem] shrink-0 place-items-center">
          <span className="grid h-[2.375rem] w-[4.25rem] place-items-center rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-elevated) text-(--sp-ink-2)">
            <Film className="size-4" />
          </span>
        </span>
        <div className="flex min-w-[10rem] flex-1 flex-col gap-1.5">
          <span className="truncate text-[13px] font-semibold text-(--sp-ink-1)">{activity.title}</span>
          <span className="truncate text-xs text-(--sp-ink-2)">Clips de stream · {label}</span>
          <ProgressBar
            size="xs"
            value={activity.percent ?? 0}
            indeterminate={activity.percent === null}
            tone="brand"
          />
        </div>
        <Button asChild size="sm" variant="secondary" className="ml-auto">
          <Link href={`/streams/${activity.jobId}`} aria-label={`Ver progreso de ${activity.title}`}>
            Ver progreso
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </Surface>
    </li>
  );
}
