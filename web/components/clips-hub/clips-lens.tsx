'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, LayoutGrid, List } from 'lucide-react';
import { demoPlaybackItem, streamPlaybackItem, type MediaPlaybackItem } from '@/lib/api/playback';
import type { StreamJob } from '@/lib/api/streams';
import { useVideoPublications, useYouTubeStatus } from '@/lib/studio-query/use-publications';
import { CLIP_SIZE, OUTPUT_STATE, type ClipSize, type HubModel } from '@/lib/clips/hub';
import {
  LIBRARY_FILTER,
  LIBRARY_STAGE,
  itemStage,
  libraryChipCounts,
  matchesFormat,
  streamActivity,
  videoDisplayTitle,
  videoKind,
  type LibraryFilter,
  type LibraryItem,
  type LibraryStage,
} from '@/lib/clips/results';
import { visorEntryId, type VisorFilter } from '@/lib/clips/visor-queue';
import { cn } from '@/lib/utils';
import { ClipCard, StreamClipCard, type ClipsViewMode } from '@/components/clips-hub/clip-card';
import { NowSection } from '@/components/clips-hub/now-section';
import { DS_FOCUS_RING } from '@/components/ds/button';
import { SectionHeader } from '@/components/ds/section-header';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Surface } from '@/components/ds/surface';
import { VideoPlayerDialog } from '@/components/videos/video-player-dialog';

type HubClip = HubModel['clips'][number];

const FILTER_LABEL: Record<LibraryFilter, string> = {
  all: 'Todos',
  short: 'Shorts',
  full: 'Demos completas',
  summary: 'Resúmenes',
  stream: 'Clips de stream',
};

const STAGE_LABEL: Record<LibraryStage, string> = {
  all: 'Todos',
  ready: 'Listos',
  working: 'En marcha',
  failed: 'Con errores',
};

const GRID_CLASS: Record<ClipSize, string> = {
  S: 'grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-3',
  M: 'grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-4',
  L: 'grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] gap-4',
};

export type ClipsLensProps = {
  clips: HubModel['clips'];
  streams: readonly StreamJob[];
  filter: VisorFilter;
  partial: boolean;
  onFilterChange: (filter: VisorFilter) => void;
  onChange: () => void;
  onOpenVisor: (entryId: string) => void;
};

export function ClipsLens({
  clips,
  streams,
  filter,
  partial,
  onFilterChange,
  onChange,
  onOpenVisor,
}: ClipsLensProps): ReactNode {
  const { format, stage } = filter;
  const setFormat = (next: LibraryFilter): void => onFilterChange({ format: next, stage });
  const setStage = (next: LibraryStage): void => onFilterChange({ format, stage: next });
  const [size, setSize] = useState<ClipSize>(CLIP_SIZE.m);
  const [viewMode, setViewMode] = useState<ClipsViewMode>('grid');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [returnFocus, setReturnFocus] = useState<HTMLElement | null>(null);
  const publicationsQuery = useVideoPublications();
  const youtubeStatusQuery = useYouTubeStatus();
  const publications = publicationsQuery.data ?? [];
  const youtubeConnected = youtubeStatusQuery.data?.connected === true;

  const streamItems = useMemo(
    () =>
      streams.flatMap((job) =>
        (job.rendered_outputs ?? [])
          .map((output) => streamPlaybackItem(job, output))
          .filter((item): item is MediaPlaybackItem => item !== null),
      ),
    [streams],
  );
  const activity = useMemo(() => streamActivity(streams), [streams]);
  const unavailableStreamOutputs = streams.filter((job) => job.rendered_outputs_unavailable === true).length;

  const items: LibraryItem[] = [
    ...clips.map((clip): LibraryItem => ({ kind: videoKind(clip.video), stage: itemStage(clip.state) })),
    ...streamItems.map((): LibraryItem => ({ kind: 'stream', stage: 'ready' })),
    ...activity.map((): LibraryItem => ({ kind: 'stream', stage: 'working' })),
  ];
  const counts = libraryChipCounts(items, { format, stage });
  const readyTotal = items.filter((item) => item.stage === 'ready').length;

  const inFormat = clips.filter((clip) => matchesFormat(videoKind(clip.video), format));
  const byState = (state: HubClip['state']): HubClip[] => inFormat.filter((clip) => clip.state === state);
  const onlyErrors = stage === LIBRARY_STAGE.failed;
  const running = onlyErrors ? [] : inFormat.filter((clip) => clip.state === OUTPUT_STATE.rec || clip.state === OUTPUT_STATE.render);
  running.sort((a, b) => Number(b.state === OUTPUT_STATE.rec) - Number(a.state === OUTPUT_STATE.rec));
  const queued = onlyErrors ? [] : byState(OUTPUT_STATE.queue);
  const streamsAtWork = !onlyErrors && matchesFormat('stream', format) ? activity : [];
  const showNow = stage !== LIBRARY_STAGE.ready;
  const showReady = !onlyErrors && stage !== LIBRARY_STAGE.working;
  const failed = onlyErrors || stage === LIBRARY_STAGE.all ? byState(OUTPUT_STATE.failed) : [];
  const idleMessage = format === LIBRARY_FILTER.all ? 'Nada en marcha ahora mismo.' : 'Nada en marcha con ese filtro.';
  const nothingNow = running.length + queued.length + streamsAtWork.length + failed.length === 0;

  const visible = showReady ? byState(OUTPUT_STATE.ready) : [];
  const visibleStreams = showReady && matchesFormat('stream', format) ? streamItems : [];
  const readyCount = visible.length + visibleStreams.length;
  let nowMessage = onlyErrors ? 'No hay vídeos con errores en esta selección.' : idleMessage;
  let readyMessage = readyTotal === 0 ? 'Aún no hay vídeos listos. Aparecerán aquí en cuanto terminen.' : 'Ningún vídeo con ese filtro.';
  if (partial) {
    nowMessage = 'No se pudo leer una parte de tus vídeos.';
    readyMessage = nowMessage;
  }
  const playable: MediaPlaybackItem[] = [
    ...visible.flatMap((clip): MediaPlaybackItem[] => {
      const item = demoPlaybackItem(clip.video);
      return item === null
        ? []
        : [{ ...item, title: videoDisplayTitle(clip.video, clip.match?.player ?? clip.video.targetName) }];
    }),
    ...visibleStreams,
  ];

  const play = (id: string, button: HTMLElement): void => {
    setActiveId(id);
    setReturnFocus(button);
    setPlayerOpen(true);
  };

  return (
    <div className="flex flex-col gap-6">
      {unavailableStreamOutputs > 0 ? (
        <Surface
          level="z2"
          role="status"
          className="flex items-center gap-2.5 border-(--sp-warning)/40 px-3.5 py-2.5 text-[13px] text-(--sp-warning)"
        >
          <AlertTriangle aria-hidden className="size-4 shrink-0" />
          <span>
            No se pudo cargar el historial de vídeos de{' '}
            {unavailableStreamOutputs === 1 ? 'un stream' : `${unavailableStreamOutputs} streams`}.
          </span>
        </Surface>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-(--sp-hairline) pb-3">
        <div role="group" aria-label="Tipo de vídeo" className="flex flex-wrap items-center gap-1.5">
          {Object.values(LIBRARY_FILTER).map((key) => {
            const active = format === key;
            const count = counts.format[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setFormat(key)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-[var(--sp-radius-control)] border px-2.5 text-xs font-medium transition-colors duration-150',
                  DS_FOCUS_RING,
                  active
                    ? 'border-transparent bg-(--sp-cta-bg) text-(--sp-cta-fg)'
                    : cn(
                        'border-(--sp-hairline) bg-(--sp-surface-card) hover:border-(--sp-hairline-strong) hover:text-(--sp-ink-1)',
                        count === 0 ? 'text-(--sp-ink-3)' : 'text-(--sp-ink-2)',
                      ),
                )}
              >
                <span>{FILTER_LABEL[key]}</span>
                <span className={cn('font-mono tabular-nums', active ? 'opacity-70' : 'text-(--sp-ink-3)')}>
                  {partial && count === 0 ? null : count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            aria-label="Estado"
            size="sm"
            value={stage}
            onValueChange={setStage}
            options={Object.values(LIBRARY_STAGE).map((key) => ({
              value: key,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  <span>{STAGE_LABEL[key]}</span>
                  <span className="font-mono text-[11px] opacity-70 tabular-nums">{partial && counts.stage[key] === 0 ? null : counts.stage[key]}</span>
                </span>
              ),
            }))}
          />
          <SegmentedControl
            aria-label="Vista"
            size="sm"
            value={viewMode}
            onValueChange={setViewMode}
            options={[
              {
                value: 'grid',
                label: (
                  <span className="inline-flex items-center gap-1" title="Vista en rejilla">
                    <LayoutGrid aria-hidden className="size-3.5" />
                    <span className="sr-only">Rejilla</span>
                  </span>
                ),
              },
              {
                value: 'list',
                label: (
                  <span className="inline-flex items-center gap-1" title="Vista en lista">
                    <List aria-hidden className="size-3.5" />
                    <span className="sr-only">Lista</span>
                  </span>
                ),
              },
            ]}
          />
          {viewMode === 'grid' ? (
            <SegmentedControl
              aria-label="Tamaño de tarjeta"
              size="sm"
              value={size}
              onValueChange={setSize}
              options={Object.values(CLIP_SIZE).map((key) => ({
                value: key,
                label: key,
              }))}
            />
          ) : null}
        </div>
      </div>

      {showNow ? (
        <NowSection running={running} queued={queued} failed={failed} streams={streamsAtWork} onChange={onChange} />
      ) : null}

      {showNow && !showReady && nothingNow ? (
        <Surface level="z2" className="p-8 text-center text-[13px] text-(--sp-ink-2)">
          {nowMessage}
        </Surface>
      ) : null}

      {showReady ? (
        <section aria-label="Vídeos listos" className="flex flex-col gap-3">
          <SectionHeader title="Listos" count={partial && readyCount === 0 ? undefined : readyCount} />
          {readyCount === 0 ? (
            <Surface level="z2" className="p-8 text-center text-[13px] text-(--sp-ink-2)">
              {readyMessage}
            </Surface>
          ) : (
            <div className={viewMode === 'list' ? 'flex flex-col gap-2.5' : cn('grid', GRID_CLASS[size])}>
              {visible.map((clip) => {
                const entryId = visorEntryId(clip);
                return (
                  <ClipCard
                    key={clip.id}
                    clip={clip}
                    size={size}
                    viewMode={viewMode}
                    publications={publications}
                    youtubeConnected={youtubeConnected}
                    onChange={onChange}
                    onPlay={(item, button) => play(item.id, button)}
                    onOpenVisor={entryId === null ? null : () => onOpenVisor(entryId)}
                  />
                );
              })}
              {visibleStreams.map((item) => (
                <StreamClipCard
                  key={item.id}
                  item={item}
                  size={size}
                  viewMode={viewMode}
                  publications={publications}
                  youtubeConnected={youtubeConnected}
                  onChange={onChange}
                  onPlay={(button) => play(item.id, button)}
                  onOpenVisor={item.format === '9:16' ? () => onOpenVisor(item.id) : null}
                />
              ))}
            </div>
          )}
        </section>
      ) : null}

      <VideoPlayerDialog
        items={playable}
        activeId={activeId}
        open={playerOpen}
        onActiveChange={setActiveId}
        onOpenChange={setPlayerOpen}
        returnFocus={returnFocus}
      />
    </div>
  );
}
