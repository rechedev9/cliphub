'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Hourglass, Pause, Play as PlayIcon, Radar, RefreshCw, RotateCcw, TriangleAlert } from 'lucide-react';
import type { Play } from '@/lib/api/types';
import {
  TACTICAL_STATES,
  fetchTacticalStatus,
  isServiceUnavailableError,
  startTacticalAnalysis,
  type TacticalStatus,
} from '@/lib/api/tactical';
import { canPreviewPlay2D, playReplayHref } from '@/lib/analysis/replay-link';
import { currentEdition } from '@/lib/edition-routes';
import { prettyMapName } from '@/lib/format';
import { loadErrorMessage } from '@/lib/load-error';
import { playDescription, playSourceRange } from '@/lib/produce/play-details';
import { playTitle } from '@/lib/produce/round-ordinals';
import { centreRound, type CentreRound } from '@/lib/replay/centre-round';
import { ReplayClock } from '@/lib/replay/clock';
import { analysisErrorMessage, loadAnalysis, type LoadedAnalysis } from '@/lib/replay/loaded-analysis';
import { namesShown } from '@/lib/replay/map-settings';
import { frameDue, loopWithin, playbackStep } from '@/lib/replay/playback';
import { isTacticalSettled, resolveTacticalPollInterval } from '@/lib/studio-query/poll-cadence';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { stateLabel } from '@/lib/tactical-labels';
import { clampToTimeline, roundClockLabelFor, timelineSeconds, timelineTick } from '@/lib/tactical-timeline';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { useMapSettings } from '@/components/replay/use-map-settings';
import { Button } from '@/components/ds/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ds/dialog';

const LazyRadarCentre = dynamic(
  () => import('@/components/replay/radar-centre').then((loaded) => loaded.RadarCentre),
  { ssr: false },
);

const PREVIEW_SPEEDS = [0.5, 1, 2] as const;

export type PlayPreview2DDialogProps = {
  play: Play | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function resolvePlaySpan(play: Play, focused: CentreRound): { from: number; to: number } {
  const { timeline } = focused;
  const roundStartSeconds = timeline.startTick / timeline.tickrate;
  const tickFrom =
    play.tickStart !== undefined ? clampToTimeline(timeline, timelineSeconds(timeline, play.tickStart)) : undefined;
  const tickTo =
    play.tickEnd !== undefined ? clampToTimeline(timeline, timelineSeconds(timeline, play.tickEnd)) : undefined;
  const secFrom =
    play.startSeconds !== undefined ? clampToTimeline(timeline, play.startSeconds - roundStartSeconds) : undefined;
  const secTo =
    play.endSeconds !== undefined ? clampToTimeline(timeline, play.endSeconds - roundStartSeconds) : undefined;

  let from = secFrom ?? tickFrom ?? timeline.freezeSeconds;
  if (tickFrom !== undefined && secFrom !== undefined) {
    from = Math.min(tickFrom, secFrom);
  }
  let to = secTo ?? tickTo ?? timeline.durationSeconds;
  if (tickTo !== undefined && secTo !== undefined) {
    to = Math.max(tickTo, secTo);
  }
  if (to <= from + 0.1) {
    from = Math.min(timeline.freezeSeconds, Math.max(0, timeline.durationSeconds - 1));
    to = timeline.durationSeconds;
  }
  return { from, to };
}

export function PlayPreview2DDialog({ play, open, onOpenChange }: PlayPreview2DDialogProps): ReactNode {
  const desktop = currentEdition() === 'desktop';
  const validPlay = play !== null && desktop && canPreviewPlay2D(play);
  const fullReplayHref = play !== null && canPreviewPlay2D(play) ? playReplayHref(play) : null;
  const sourceRange = play !== null ? playSourceRange(play) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Radar className="size-4 text-(--sp-accent)" aria-hidden />
            <span>{play !== null ? playTitle(play, undefined) : 'Vista 2D'}</span>
          </DialogTitle>
          <DialogDescription>
            {play !== null ? (
              <>
                {playDescription(play)}
                {sourceRange !== null ? ` · Demo ${sourceRange}` : ''}
              </>
            ) : (
              'Previsualización táctica en 2D.'
            )}
          </DialogDescription>
        </DialogHeader>

        {validPlay && play !== null ? (
          <PlayPreviewBody play={play} />
        ) : (
          <p className="rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-4 py-6 text-center text-[13px] text-(--sp-ink-2)">
            Esta jugada no tiene una vista previa 2D disponible aquí.
          </p>
        )}

        <DialogFooter className="items-center sm:justify-between">
          {fullReplayHref !== null ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={fullReplayHref}>
                <ExternalLink aria-hidden />
                Abrir en Replay completo
              </Link>
            </Button>
          ) : (
            <span />
          )}
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="sm">
              Cerrar
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PlayPreviewBody({ play }: { play: Play }): ReactNode {
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const statusQuery = useQuery<TacticalStatus>({
    queryKey: studioQueryKeys.tactical.status(play.matchId),
    queryFn: () => fetchTacticalStatus(play.matchId),
    refetchOnWindowFocus: (query) => !isTacticalSettled(query.state.data?.state),
    refetchInterval: (query) =>
      resolveTacticalPollInterval({
        windowActive: activity.windowActive,
        state: query.state.data?.state,
      }),
  });

  const start = useCallback(async () => {
    setStarting(true);
    setStartError(null);
    try {
      const next = await startTacticalAnalysis(play.matchId);
      queryClient.setQueryData(studioQueryKeys.tactical.status(play.matchId), next);
    } catch (err) {
      setStartError(loadErrorMessage({ error: err, lead: 'No se pudo empezar el análisis 2D.' }));
    } finally {
      setStarting(false);
    }
  }, [play.matchId, queryClient]);

  const status = statusQuery.data ?? null;
  if (status === null) {
    if (statusQuery.error !== null && isServiceUnavailableError(statusQuery.error)) {
      return (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-4 py-8 text-center">
          <TriangleAlert className="size-5 text-(--sp-ink-2)" aria-hidden />
          <p className="text-[13px] text-(--sp-ink-2)">No se pudo conectar con Studio para leer el análisis 2D.</p>
          <Button type="button" size="sm" variant="secondary" onClick={() => void statusQuery.refetch()}>
            <RefreshCw aria-hidden />
            Reintentar
          </Button>
        </div>
      );
    }
    return <div className="aspect-square w-full animate-pulse rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1)" />;
  }

  switch (status.state) {
    case TACTICAL_STATES.none:
      return (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-5 py-8 text-center">
          <Radar className="size-6 text-(--sp-accent)" aria-hidden />
          <div className="space-y-1">
            <p className="text-[14px] font-semibold text-(--sp-ink-1)">Esta demo aún no tiene análisis 2D</p>
            <p className="text-[12px] text-(--sp-ink-2)">
              Reconstruye las posiciones de todos los jugadores y utilidades en local para ver la jugada en el mapa.
            </p>
          </div>
          <Button type="button" size="sm" onClick={start} disabled={starting}>
            <Radar aria-hidden />
            {starting ? 'Iniciando…' : 'Analizar en 2D'}
          </Button>
          {startError !== null ? <p className="text-[12px] text-destructive">{startError}</p> : null}
        </div>
      );
    case TACTICAL_STATES.queued:
    case TACTICAL_STATES.running:
      return (
        <div aria-live="polite" className="flex flex-col items-center gap-2.5 rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-5 py-10 text-center">
          <Hourglass className="size-6 animate-pulse text-(--sp-accent)" aria-hidden />
          <p className="text-[14px] font-semibold text-(--sp-ink-1)">{stateLabel(status.state)}</p>
          <p className="text-[12px] text-(--sp-ink-2)">
            Leyendo posiciones de la demo. La vista previa aparecerá automáticamente al terminar.
          </p>
        </div>
      );
    case TACTICAL_STATES.failed:
      return (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-5 py-8 text-center">
          <TriangleAlert className="size-6 text-destructive" aria-hidden />
          <div className="space-y-1">
            <p className="text-[14px] font-semibold text-(--sp-ink-1)">El análisis 2D falló</p>
            <p className="font-mono text-[12px] break-words text-destructive">
              {status.error ?? 'Error desconocido al analizar la demo.'}
            </p>
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={start} disabled={starting}>
            <RefreshCw aria-hidden />
            {starting ? 'Reintentando…' : 'Reintentar análisis'}
          </Button>
          {startError !== null ? <p className="text-[12px] text-destructive">{startError}</p> : null}
        </div>
      );
    case TACTICAL_STATES.ready:
      return <ReadyPlayPreview play={play} />;
  }
}

function ReadyPlayPreview({ play }: { play: Play }): ReactNode {
  const analysisQuery = useQuery<LoadedAnalysis>({
    queryKey: studioQueryKeys.tactical.analysis(play.matchId),
    queryFn: () => loadAnalysis({ kind: 'job', id: play.matchId }),
    staleTime: Infinity,
  });

  if (analysisQuery.error !== null) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-4 py-8 text-center">
        <TriangleAlert className="size-5 text-destructive" aria-hidden />
        <p className="text-[13px] text-(--sp-ink-2)">{analysisErrorMessage(analysisQuery.error)}</p>
        <Button type="button" size="sm" variant="secondary" onClick={() => void analysisQuery.refetch()}>
          <RefreshCw aria-hidden />
          Reintentar
        </Button>
      </div>
    );
  }

  const analysis = analysisQuery.data;
  if (analysis === undefined) {
    return <div className="aspect-square w-full animate-pulse rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1)" />;
  }

  const round = analysis.round(play.round);
  if (round === undefined) {
    return (
      <div className="rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-4 py-8 text-center text-[13px] text-(--sp-ink-2)">
        No se encontraron datos de la ronda {play.round} en el análisis táctico.
      </div>
    );
  }

  return <PlayPreviewPlayer play={play} analysis={analysis} roundNumber={round.number} />;
}

function PlayPreviewPlayer({
  play,
  analysis,
  roundNumber,
}: {
  play: Play;
  analysis: LoadedAnalysis;
  roundNumber: number;
}): ReactNode {
  const [mapSettings] = useMapSettings();
  const namesOn = namesShown(mapSettings, false);
  const clock = useMemo(() => new ReplayClock(), []);
  const scrubRef = useRef<HTMLInputElement>(null);
  const clockLabelRef = useRef<HTMLSpanElement>(null);
  const scrubbingRef = useRef(false);
  const seekedRef = useRef(false);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [zoomSlot, setZoomSlot] = useState<HTMLDivElement | null>(null);
  const noop = useCallback(() => {}, []);

  const round = analysis.round(roundNumber);
  const focused = useMemo<CentreRound | null>(() => {
    if (round === undefined) return null;
    return centreRound({
      key: `${play.matchId}:${round.number}:${play.id}`,
      matchId: play.matchId,
      doc: analysis.doc,
      round,
      frames: analysis.framesFor(round.number),
      names: namesOn,
      focused: true,
    });
  }, [analysis, namesOn, play.id, play.matchId, round]);

  const span = useMemo(
    () => (focused === null ? { from: 0, to: 1 } : resolvePlaySpan(play, focused)),
    [focused, play],
  );

  const focusSlots = useMemo(() => {
    const targetSteamId = play.player?.steamId ?? play.focusSteamId;
    if (targetSteamId === undefined) return [];
    const matched = analysis.doc.players.find((player) => player.steamid64 === targetSteamId);
    return matched === undefined ? [] : [matched.slot];
  }, [analysis.doc.players, play.focusSteamId, play.player]);

  const tickOf = useCallback(
    (entryRound: CentreRound, seconds: number) => timelineTick(entryRound.timeline, seconds),
    [],
  );

  useEffect(() => {
    seekedRef.current = false;
    clock.set(span.from);
    setPlaying(true);
  }, [clock, span.from, span.to]);

  useEffect(() => {
    if (focused === null) return;
    const update = (seconds: number): void => {
      const label = roundClockLabelFor(focused.timeline, seconds);
      if (scrubRef.current !== null) {
        scrubRef.current.value = String(seconds);
        scrubRef.current.setAttribute('aria-valuetext', label);
      }
      if (clockLabelRef.current !== null && clockLabelRef.current.textContent !== label) {
        clockLabelRef.current.textContent = label;
      }
    };
    update(clock.seconds);
    return clock.subscribe(update);
  }, [clock, focused]);

  useEffect(() => {
    if (!playing || focused === null) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number): void => {
      if (!frameDue(now - last, mapSettings.fps)) {
        frame = requestAnimationFrame(step);
        return;
      }
      const next = playbackStep({
        position: clock.seconds,
        elapsedMs: now - last,
        speed,
        durationSeconds: span.to,
        loop: true,
        scrubbing: scrubbingRef.current,
        seeked: seekedRef.current,
        hasNext: false,
        startSeconds: span.from,
      });
      last = now;
      if (next.action !== 'hold') {
        seekedRef.current = false;
        clock.set(loopWithin(next.position, span));
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [clock, focused, mapSettings.fps, playing, span, speed]);

  if (focused === null) return null;

  const mapLabel = analysis.doc.demo.map ? prettyMapName(analysis.doc.demo.map) : '';
  const rounds = [focused];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-(--sp-hairline) bg-[#0b0c0e]">
        <LazyRadarCentre
          mode="single"
          rounds={rounds}
          clock={clock}
          tickOf={tickOf}
          telestrator={null}
          followSlot={null}
          onFollowSlot={noop}
          focus={focusSlots}
          onPickSlot={noop}
          onHoverSlot={noop}
          onCopySlot={noop}
          settings={mapSettings}
          barSlot={zoomSlot}
        />
        <div
          ref={setZoomSlot}
          className="pointer-events-auto absolute top-2 right-2 z-10 rounded-md border border-white/10 bg-black/65 px-1 py-0.5 backdrop-blur-xs"
        />
        {mapLabel !== '' ? (
          <span className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white/85 backdrop-blur-xs">
            {mapLabel} · Ronda {roundNumber}
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-(--sp-hairline) bg-(--sp-surface-1) px-2.5 py-2">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={playing ? 'Pausar vista 2D' : 'Reproducir vista 2D'}
          onClick={() => setPlaying((value) => !value)}
        >
          {playing ? <Pause aria-hidden /> : <PlayIcon aria-hidden />}
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Reiniciar tramo"
          title="Reiniciar tramo"
          onClick={() => {
            seekedRef.current = true;
            clock.set(span.from);
          }}
        >
          <RotateCcw aria-hidden />
        </Button>
        <input
          ref={scrubRef}
          type="range"
          min={span.from}
          max={span.to}
          step={0.05}
          defaultValue={span.from}
          aria-label="Posición de la jugada en el tramo"
          onPointerDown={() => {
            scrubbingRef.current = true;
          }}
          onPointerUp={() => {
            scrubbingRef.current = false;
            seekedRef.current = true;
          }}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) clock.set(next);
          }}
          className="h-1.5 min-w-0 flex-1 cursor-pointer accent-(--sp-accent)"
        />
        <span ref={clockLabelRef} className="w-11 shrink-0 text-right font-mono text-[12px] text-(--sp-ink-2) tabular-nums" />
        <div className="flex shrink-0 items-center gap-0.5">
          {PREVIEW_SPEEDS.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setSpeed(option)}
              className={
                speed === option
                  ? 'rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold bg-white/15 text-(--sp-ink-1)'
                  : 'rounded px-1.5 py-0.5 font-mono text-[11px] text-(--sp-ink-3) hover:text-(--sp-ink-1)'
              }
            >
              {option}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
