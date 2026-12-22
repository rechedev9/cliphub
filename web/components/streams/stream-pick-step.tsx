'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Play, Square } from 'lucide-react';
import { streamsApi, type StreamEditPlan, type StreamJob, type StreamPlayScan } from '@/lib/api/streams';
import { streamSummaryHref } from '@/lib/clips/routes';
import { scanVoiceSettings } from '@/lib/streams/detection';
import { searchInProgress } from '@/lib/streams/finding';
import { pruneStreamGroups } from '@/lib/streams/groups';
import { momentLengthLabel, momentsRangeIssue, removeMoments } from '@/lib/streams/moments';
import { pickCards, pickCtaLabel, takePendingPicks, untouchedPicks, withInitialPicks, type PickCard } from '@/lib/streams/pick';
import { errorMessage, formatStreamClock, nextClipId } from '@/lib/streams/plan';
import { clipsWithPlays } from '@/lib/streams/plays';
import { withoutWarmup } from '@/lib/streams/warmup';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useStartStreamPlayScanMutation } from '@/lib/studio-query/use-streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { CreationLayout } from '@/components/ds/creation-layout';
import { OperationProgress } from '@/components/produce/workspace-status';
import { PlayFrame } from '@/components/streams/play-frame';
import type { StreamMoments } from '@/components/streams/use-stream-moments';
import { useIgnoreWarmup } from '@/components/streams/warmup-switch';
import { cn } from '@/lib/utils';

const POLL_MS = 1000;
const SCAN_FAIL_MESSAGE = 'No pudimos buscar jugadas. Vuelve a intentarlo.';

function CardPreview({ jobId, card, onEnd }: { jobId: string; card: PickCard; onEnd: () => void }): ReactNode {
  return (
    <video
      src={streamsApi.sourceUrl(jobId)}
      autoPlay
      playsInline
      aria-label={card.title}
      className="absolute inset-0 size-full object-cover"
      onLoadedMetadata={(event) => {
        event.currentTarget.currentTime = card.start_seconds;
      }}
      onTimeUpdate={(event) => {
        if (event.currentTarget.currentTime >= card.end_seconds) onEnd();
      }}
      onEnded={onEnd}
      onError={onEnd}
    />
  );
}

function PickTile({
  jobId,
  card,
  disabled,
  playing,
  onToggle,
  onPlayToggle,
  onPlayEnd,
}: {
  jobId: string;
  card: PickCard;
  disabled: boolean;
  playing: boolean;
  onToggle: () => void;
  onPlayToggle: () => void;
  onPlayEnd: () => void;
}): ReactNode {
  const chosen = card.covering.length > 0;
  return (
    <li className="relative">
      <button
        type="button"
        aria-pressed={chosen}
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          'block w-full overflow-hidden rounded-[var(--sp-radius-card)] border-2 text-left transition-colors',
          DS_FOCUS_RING,
          chosen ? 'border-(--sp-brand-pulse)' : 'border-(--sp-hairline) hover:border-(--sp-hairline-strong)',
        )}
      >
        <PlayFrame jobId={jobId} seconds={card.frameSeconds} width={270} height={480} className="aspect-[9/16] w-full" />
        <span
          aria-hidden
          className={cn(
            'absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-full border',
            chosen ? 'border-(--sp-brand-pulse) bg-(--sp-brand-pulse) text-white' : 'border-white/70 bg-black/50 text-transparent',
          )}
        >
          <Check className="size-4" strokeWidth={3} />
        </span>
        <span className="flex flex-col gap-0.5 bg-(--sp-surface-card) px-3 py-2">
          <span className="truncate text-sm font-semibold text-(--sp-ink-1)">{card.title}</span>
          <span className="text-xs tabular-nums text-(--sp-ink-3)">
            {formatStreamClock(card.start_seconds)} · {momentLengthLabel(card.end_seconds - card.start_seconds)}
          </span>
        </span>
      </button>
      {playing ? (
        <div className="pointer-events-none absolute inset-x-0.5 top-0.5 aspect-[9/16] overflow-hidden rounded-t-[var(--sp-radius-card)]">
          <CardPreview jobId={jobId} card={card} onEnd={onPlayEnd} />
        </div>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="absolute left-2 top-2 z-10"
        aria-label={playing ? `Parar ${card.title}` : `Ver ${card.title}, ${formatStreamClock(card.start_seconds)}`}
        onClick={onPlayToggle}
      >
        {playing ? <Square aria-hidden /> : <Play aria-hidden />}
      </Button>
    </li>
  );
}

export function StreamPickStep({
  job,
  plan,
  moments,
  stepper,
  sourceDuration,
  busy,
  error,
  onPlanChange,
  onContinue,
  onAdjust,
  onBack,
}: {
  job: StreamJob;
  plan: StreamEditPlan;
  moments: StreamMoments;
  stepper: ReactNode;
  sourceDuration: number;
  busy: boolean;
  error: string | null;
  onPlanChange: (plan: StreamEditPlan) => void;
  onContinue: () => void;
  onAdjust: () => void;
  onBack: () => void;
}): ReactNode {
  const queryClient = useQueryClient();
  const { windowActive, captureActive } = useStudioActivity();
  const startScan = useStartStreamPlayScanMutation();
  const autoStarted = useRef(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [ignoreWarmup] = useIgnoreWarmup();

  const playsQuery = useQuery<StreamPlayScan>({
    queryKey: studioQueryKeys.streams.plays(job.id),
    queryFn: () => streamsApi.getPlays(job.id),
    refetchInterval: (query) => {
      if (!windowActive || query.state.data?.status !== 'running') return false;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : POLL_MS;
    },
  });
  const scan = playsQuery.data;
  const requestError = playsQuery.error ?? startScan.error;
  let failure: string | null = null;
  if (requestError) failure = errorMessage(requestError, SCAN_FAIL_MESSAGE);
  else if (scan?.status === 'failed' || scan?.error) failure = scan.error ?? SCAN_FAIL_MESSAGE;

  const start = () => {
    startScan.mutate(
      { jobId: job.id, voice: scanVoiceSettings(scan?.voice) },
      { onSuccess: (started) => queryClient.setQueryData(studioQueryKeys.streams.plays(job.id), started) },
    );
  };

  useEffect(() => {
    if (busy || scan?.status !== 'idle' || autoStarted.current) return;
    autoStarted.current = true;
    start();
  });

  useEffect(() => {
    if (busy || scan?.status !== 'done' || scan.plays.length === 0) return;
    if (!takePendingPicks(window.localStorage, job.id) || plan.clips.length > 0) return;
    onPlanChange({ ...plan, clips: withInitialPicks(withoutWarmup(scan.plays, ignoreWarmup).plays, nextClipId) });
  }, [busy, scan, job.id, plan, onPlanChange, ignoreWarmup]);

  const done = scan !== undefined && !searchInProgress(scan) && scan.status !== 'failed';
  const cards = pickCards(done ? withoutWarmup(scan.plays, ignoreWarmup).plays : [], plan.clips);
  const empty = done && cards.length === 0;
  const issue = plan.clips.length > 0 ? momentsRangeIssue({ clips: plan.clips, sourceDuration }) : null;

  const toggle = (card: PickCard) => {
    if (card.covering.length === 0) {
      if (card.play) onPlanChange(pruneStreamGroups({ ...plan, clips: clipsWithPlays(plan.clips, [card.play], nextClipId) }));
    } else if (card.play && untouchedPicks(card, plan.groups)) {
      onPlanChange(removeMoments(plan, card.covering.map((clip) => clip.id)).plan);
    } else {
      moments.removeClips(card.covering);
    }
  };

  if (empty) {
    return (
      <CreationLayout stepper={stepper}>
        <div className="flex flex-col items-center gap-5 pt-10 text-center">
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">No hemos encontrado jugadas en este vídeo</h1>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" variant="primary" onClick={onAdjust}>
              Marcar un momento a mano
            </Button>
            <Button type="button" variant="secondary" onClick={onBack}>
              Usar otro vídeo
            </Button>
          </div>
        </div>
      </CreationLayout>
    );
  }

  const searching = !done && failure === null;
  const problem = error ?? issue;

  return (
    <CreationLayout
      stepper={stepper}
      wide
      actions={
        <div className="flex flex-col gap-2">
          {problem ? (
            <p role="alert" className="flex items-start gap-2 text-xs text-(--sp-danger)">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{problem}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" onClick={onBack}>
              Tus proyectos
            </Button>
            <Button type="button" variant="ghost" onClick={onAdjust}>
              Ajustar momentos
            </Button>
            {job.source_kind === 'vod' ? (
              <Button asChild variant="ghost">
                <Link href={streamSummaryHref(job.id)}>Hacer resumen horizontal</Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="primary"
              className="ml-auto"
              disabled={busy || plan.clips.length === 0 || issue !== null}
              onClick={onContinue}
            >
              {pickCtaLabel(plan.clips.length)}
            </Button>
          </div>
        </div>
      }
    >
      <h1 className="pt-2 text-center text-[22px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">Toca las que te gusten</h1>
      {searching ? (
        <OperationProgress stage="Buscando tus jugadas" percent={Math.round((scan?.progress ?? 0) * 100)} tone="brand" />
      ) : null}
      {failure ? (
        <div className="flex flex-col items-center gap-2">
          <p role="alert" className="text-sm text-(--sp-danger)">
            {failure}
          </p>
          <Button type="button" variant="secondary" size="sm" disabled={busy || startScan.isPending} onClick={start}>
            Volver a buscar
          </Button>
        </div>
      ) : null}
      <ul aria-label="Jugadas" className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
        {cards.map((card) => (
          <PickTile
            key={card.id}
            jobId={job.id}
            card={card}
            disabled={busy}
            playing={playingId === card.id}
            onToggle={() => toggle(card)}
            onPlayToggle={() => setPlayingId((current) => (current === card.id ? null : card.id))}
            onPlayEnd={() => setPlayingId((current) => (current === card.id ? null : current))}
          />
        ))}
      </ul>
    </CreationLayout>
  );
}
