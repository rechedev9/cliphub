'use client';

import { useState, type ReactNode } from 'react';
import { Flag, Play } from 'lucide-react';
import type { StreamClipRange, StreamEditPlan, StreamJob, StreamPlay } from '@/lib/api/streams';
import { momentLengthLabel, momentsInOrder } from '@/lib/streams/moments';
import { shortsWord } from '@/lib/streams/editor';
import { joinStreamMoments, splitStreamGroup, type StreamShort } from '@/lib/streams/groups';
import { StreamReviewList } from '@/components/streams/stream-review-list';
import { MOMENTS_KEY, momentsShortcutLegend, removableMomentId } from '@/lib/streams/moments-keys';
import { fullVideoMoment } from '@/lib/streams/mark-moment';
import { clipOutputDuration, formatStreamClock } from '@/lib/streams/plan';
import { orderPlays, type PlayOrder } from '@/lib/streams/plays';
import { cn } from '@/lib/utils';
import { StreamClipEditor } from '@/components/streams/clip-editor';
import { StreamDetectedPlays } from '@/components/streams/detected-plays';
import { Kbd } from '@/components/streams/kbd';
import { focusPlayRow, useMomentsShortcuts } from '@/components/streams/use-moments-shortcuts';
import type { StreamMoments } from '@/components/streams/use-stream-moments';
import { Button } from '@/components/ds/button';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';

function MomentsStrip({
  clips,
  selectedClipId,
  disabled,
  vod,
  onPlay,
  onPlayAll,
}: {
  clips: readonly StreamClipRange[];
  selectedClipId: string | null;
  disabled: boolean;
  vod: boolean;
  onPlay: (clip: StreamClipRange) => void;
  onPlayAll: () => void;
}): ReactNode {
  const moments = momentsInOrder(clips);
  return (
    <section
      aria-label="Tus momentos"
      className="flex min-w-0 flex-col gap-3 rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-shell) p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-sm font-semibold text-(--sp-ink-1)">
          Tus momentos<span className="ml-1.5 tabular-nums text-(--sp-ink-3)">{moments.length}</span>
        </h3>
        {moments.length > 1 ? (
          <Button variant="secondary" size="sm" className="ml-auto" disabled={disabled} onClick={onPlayAll}>
            <Play aria-hidden />
            Ver todos seguidos
          </Button>
        ) : null}
      </div>
      {moments.length ? (
        <ul className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
          {moments.map(({ clip, number }) => {
            const selected = clip.id === selectedClipId;
            return (
              <li key={clip.id} className="min-w-0">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => onPlay(clip)}
                  className={cn(
                    'flex w-full min-w-0 items-center gap-2 rounded-[var(--sp-radius-control)] border px-2.5 py-2 text-left text-xs transition-colors',
                    selected
                      ? 'border-white/35 bg-(--sp-surface-elevated) shadow-(--sp-rim-light-subtle)'
                      : 'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong)',
                  )}
                >
                  <span
                    aria-hidden
                    className="grid h-6 min-w-6 shrink-0 place-items-center rounded-[var(--sp-radius-control)] bg-(--sp-brand-pulse) px-1 text-[11px] font-bold tabular-nums text-white"
                  >
                    {number}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold text-(--sp-ink-1)">
                      <span className="sr-only">{number}. </span>
                      {clip.title?.trim() || `Momento ${number}`}
                    </span>
                    <span className="text-[11px] tabular-nums text-(--sp-ink-3)">
                      {formatStreamClock(clip.start_seconds)} · {momentLengthLabel(clipOutputDuration(clip))}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-(--sp-ink-3)">
          Aquí irá lo que te quedes.{' '}
          {vod ? 'Pulsa una jugada para verla y, si te gusta, añádela.' : 'Marca un momento para empezar.'}
        </p>
      )}
    </section>
  );
}

function ShortSourcePanel({
  plan,
  sourceDuration,
  busy,
  onUseFull,
}: {
  plan: StreamEditPlan;
  sourceDuration: number;
  busy: boolean;
  onUseFull: () => void;
}): ReactNode {
  const canUseFull = fullVideoMoment({ clips: plan.clips, sourceDuration }) !== null;
  return (
    <section
      aria-label="Vídeo corto"
      className="flex flex-col gap-3 rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-shell) p-3"
    >
      <h3 className="font-display text-sm font-semibold text-(--sp-ink-1)">Vídeo corto</h3>
      {sourceDuration > 0 ? <p className="text-xs text-(--sp-ink-2)">Dura {formatStreamClock(sourceDuration)}.</p> : null}
      <p className="text-xs text-(--sp-ink-2)">En un vídeo corto no buscamos jugadas. Lo normal es usarlo entero.</p>
      {canUseFull ? (
        <Button variant="primary" size="sm" disabled={busy} onClick={onUseFull}>
          Usar vídeo completo
        </Button>
      ) : null}
      <p className="text-xs text-(--sp-ink-3)">O quédate solo con un trozo: muévete por la línea de tiempo y pulsa «Marcar momento aquí».</p>
    </section>
  );
}

function ShortcutLegend({ vod }: { vod: boolean }): ReactNode {
  return (
    <ul aria-label="Atajos de teclado" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-(--sp-ink-3)">
      {momentsShortcutLegend({ vod }).map(({ keys, label }) => (
        <li key={label} className="flex items-center gap-1">
          {keys.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
          <span>{label}</span>
        </li>
      ))}
    </ul>
  );
}

export function StreamMomentsStep({
  job,
  plan,
  moments,
  shorts,
  onPlanChange,
  sourceDuration,
  playheadSeconds,
  selectedClipId,
  cardClipId,
  plays,
  foundPlays,
  activePlayId,
  busy,
  stepper,
  footer,
  player,
  timeline,
  onWatchPlay,
  onPlayMoment,
  onPlayAll,
  onPlaySelected,
  onTogglePlay,
  onPlaysFound,
}: {
  job: StreamJob;
  plan: StreamEditPlan;
  moments: StreamMoments;
  shorts: readonly StreamShort[];
  onPlanChange: (plan: StreamEditPlan) => void;
  sourceDuration: number;
  playheadSeconds: number;
  selectedClipId: string | null;
  cardClipId: string | null;
  plays: readonly StreamPlay[];
  foundPlays: readonly StreamPlay[];
  activePlayId: string | null;
  busy: boolean;
  stepper?: ReactNode;
  footer?: ReactNode;
  player: ReactNode;
  timeline: ReactNode;
  onWatchPlay: (play: StreamPlay) => void;
  onPlayMoment: (clip: StreamClipRange) => void;
  onPlayAll: () => void;
  onPlaySelected: () => void;
  onTogglePlay: () => void;
  onPlaysFound: (plays: readonly StreamPlay[]) => void;
}): ReactNode {
  const isVod = job.source_kind === 'vod';
  const [order, setOrder] = useState<PlayOrder>('best');
  const canMark = !busy && sourceDuration > 0;
  const removableId = removableMomentId({ clips: plan.clips, selectedClipId, selectedPlayId: activePlayId });
  useMomentsShortcuts({
    state: {
      plays: isVod ? orderPlays(plays, order) : [],
      clips: plan.clips,
      selectedPlayId: activePlayId,
      selectedClipId,
      canMark,
      busy,
    },
    onAction: (action) => {
      if (action.kind === 'toggle-play') onTogglePlay();
      else if (action.kind === 'watch-play') {
        onWatchPlay(action.play);
        focusPlayRow(action.play.id);
      } else if (action.kind === 'add-play') moments.addPlays([action.play]);
      else if (action.kind === 'jump') moments.selectClip(action.clip);
      else if (action.kind === 'remove') moments.removeClip(action.clip);
      else moments.markHere(playheadSeconds);
    },
  });

  return (
    <WorkspaceSplitLayout
      stepper={stepper}
      stage={
        <div className="flex min-w-0 flex-col gap-4">
          {player}
          <section aria-label="Línea de tiempo y momento" className="flex min-w-0 flex-col gap-3">
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={!canMark}
              aria-keyshortcuts="M"
              onClick={() => moments.markHere(playheadSeconds)}
            >
              <Flag aria-hidden />
              Marcar momento aquí
              <Kbd>{MOMENTS_KEY.mark}</Kbd>
            </Button>
            {timeline}
            <StreamClipEditor
              clips={plan.clips}
              plays={foundPlays}
              sourceDuration={sourceDuration}
              selectedClipId={cardClipId}
              shortcutClipId={removableId}
              onChange={moments.setClips}
              onSelect={moments.selectClip}
              onRemove={moments.removeClip}
              onNudgeEdge={moments.nudgeEdge}
              onSuggest={(clip) => moments.restoreSuggestedCut(clip, foundPlays)}
              disabled={busy}
              onPlay={onPlaySelected}
            />
          </section>
          <MomentsStrip
            clips={plan.clips}
            selectedClipId={selectedClipId}
            disabled={busy}
            vod={isVod}
            onPlay={onPlayMoment}
            onPlayAll={onPlayAll}
          />
        </div>
      }
      inspector={
        <div className="flex min-w-0 flex-col gap-3">
          {plan.clips.length > 1 ? (
            <section className="flex flex-col gap-2 rounded-[var(--sp-radius-card)] border border-(--sp-hairline) p-3">
              <h3 className="text-sm font-semibold">Salida · {shortsWord(shorts.length)}</h3>
              <p className="text-xs text-(--sp-ink-2)">
                {shorts.length === plan.clips.length ? 'Cada momento se exportará por separado.' : 'Los momentos agrupados se exportarán juntos.'}
              </p>
              {shorts.length === plan.clips.length ? (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => onPlanChange(joinStreamMoments(plan, plan.clips.map((clip) => clip.id)))}>
                  Juntar todos en un Short
                </Button>
              ) : null}
              {shorts.length === 1 && shorts[0]?.groupId ? (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => onPlanChange(splitStreamGroup(plan, shorts[0]?.groupId ?? ''))}>
                  Crear un Short por momento
                </Button>
              ) : null}
              <details>
                <summary className="cursor-pointer text-xs font-medium text-(--sp-ink-2)">Organizar momentos y Shorts</summary>
                <div className="mt-2">
                  <StreamReviewList
                    plan={plan}
                    shorts={shorts}
                    selectedShortId={shorts.find((s) => s.clips.some((c) => c.id === cardClipId))?.id ?? null}
                    disabled={busy}
                    onPlanChange={onPlanChange}
                    onSelect={(short) => { if (short.clips[0]) moments.selectClip(short.clips[0]); }}
                  />
                </div>
              </details>
            </section>
          ) : null}
          {isVod ? (
            <StreamDetectedPlays
              jobId={job.id}
              vod
              clips={plan.clips}
              disabled={busy}
              activePlayId={activePlayId}
              order={order}
              onOrderChange={setOrder}
              onAdd={moments.addPlays}
              onWatch={onWatchPlay}
              onJump={moments.selectClip}
              onPlaysFound={onPlaysFound}
            />
          ) : (
            <ShortSourcePanel
              plan={plan}
              sourceDuration={sourceDuration}
              busy={busy}
              onUseFull={moments.addFullVideo}
            />
          )}
          <ShortcutLegend vod={isVod} />
        </div>
      }
      inspectorFooter={footer}
    />
  );
}
