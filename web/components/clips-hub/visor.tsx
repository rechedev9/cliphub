'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { visorAfterDelete, type VisorEntry } from '@/lib/clips/visor-queue';
import { claimMediaPlayback } from '@/lib/media-playback-owner';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { ReelCover } from '@/components/brand/reel-cover';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { VisorActions } from '@/components/clips-hub/visor-actions';
import { PlatformLayerPicker, PlatformLayerShapes, usePlatformLayer } from '@/components/clips-hub/visor-platform-layer';
import {
  computeVisorReelSlots,
  resolveCenterSlotTransform,
  resolveVisorGlowColor,
} from '@/components/clips-hub/visor-reel';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';

const MUTED_STORAGE_KEY = 'cliphub-visor-muted';
const WHEEL_STEP_PX = 40;
const WHEEL_GESTURE_GAP_MS = 200;
const DRAG_SHARE = 0.18;
const FLICK_PX_PER_MS = 0.5;
const TAP_PX = 6;
const EDGE_DAMPING = 0.3;

export type VisorProps = {
  entries: readonly VisorEntry[];
  currentId: string;
  onMove: (entryId: string) => void;
  onClose: () => void;
  onChange: () => void;
};

type Drag = { pointerId: number; startX: number; startAt: number; offset: number };
type WheelGesture = { sum: number; lastAt: number; moved: boolean };

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean): boolean {
  try {
    localStorage.setItem(MUTED_STORAGE_KEY, muted ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

export function Visor({ entries: queued, currentId, onMove, onClose, onChange }: VisorProps): ReactNode {
  const [unplayable, setUnplayable] = useState<ReadonlySet<string>>(() => new Set());
  const entries = useMemo(() => queued.filter((entry) => !unplayable.has(entry.id)), [queued, unplayable]);
  const index = Math.max(0, entries.findIndex((entry) => entry.id === currentId));
  const current = entries[index];
  const stageRef = useRef<HTMLDivElement>(null);
  const wheel = useRef<WheelGesture>({ sum: 0, lastAt: 0, moved: false });
  const drag = useRef<Drag | null>(null);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const [muted, setMuted] = useState(readMuted);
  const [secondaryMediaActive, setSecondaryMediaActive] = useState(false);
  const shownId = current?.id ?? null;
  const [pausedId, setPausedId] = useState<string | null>(null);
  const paused = shownId !== null && pausedId === shownId;
  const setPaused = useCallback((next: boolean): void => setPausedId(next ? shownId : null), [shownId]);
  const togglePaused = (): void => setPausedId((was) => (was === shownId ? null : shownId));
  const [layer, setLayer] = usePlatformLayer();
  const { captureActive, windowActive } = useStudioActivity();
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = (): void => setReducedMotion(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  const flat = captureActive || !windowActive || reducedMotion;

  const step = useCallback(
    (delta: 1 | -1): void => {
      const next = entries[index + delta];
      if (next === undefined) return;
      onMove(next.id);
    },
    [entries, index, onMove],
  );

  useEffect(() => {
    if (shownId !== null) stageRef.current?.focus({ preventScroll: true });
  }, [shownId]);

  const toggleMuted = (): void => {
    setMuted((was) => {
      writeMuted(!was);
      return !was;
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || !ownsEvent(event)) return;
    if (event.key === ' ' && event.target instanceof Element && event.target.closest('button') !== null) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => step(-1),
      ArrowRight: () => step(1),
      ArrowUp: () => step(-1),
      ArrowDown: () => step(1),
      ' ': togglePaused,
      m: toggleMuted,
      M: toggleMuted,
    };
    const action = actions[event.key];
    if (action === undefined) return;
    event.preventDefault();
    action();
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>): void => {
    if (!ownsEvent(event)) return;
    const gesture = wheel.current;
    const now = performance.now();
    if (now - gesture.lastAt > WHEEL_GESTURE_GAP_MS) Object.assign(gesture, { sum: 0, moved: false });
    gesture.lastAt = now;
    if (gesture.moved) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    gesture.sum += delta;
    if (Math.abs(gesture.sum) < WHEEL_STEP_PX) return;
    gesture.moved = true;
    step(gesture.sum > 0 ? 1 : -1);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || drag.current !== null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startAt: performance.now(), offset: 0 };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    const raw = event.clientX - active.startX;
    const pastEdge = (raw > 0 && index === 0) || (raw < 0 && index === entries.length - 1);
    active.offset = pastEdge ? raw * EDGE_DAMPING : raw;
    if (Math.abs(raw) > TAP_PX) setDragOffset(active.offset);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>): void => {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragOffset(null);
    const moved = event.clientX - active.startX;
    if (Math.abs(moved) <= TAP_PX) {
      togglePaused();
      return;
    }
    const width = stageRef.current?.clientWidth ?? 1;
    const speed = Math.abs(moved) / Math.max(1, performance.now() - active.startAt);
    if (Math.abs(moved) > width * DRAG_SHARE || speed > FLICK_PX_PER_MS) step(moved < 0 ? 1 : -1);
  };

  const onPointerCancel = (): void => {
    drag.current = null;
    setDragOffset(null);
  };

  if (current === undefined) return null;

  const leave = (): void => {
    const next = visorAfterDelete(entries, current.id);
    if (next === null) onClose();
    else onMove(next);
  };
  const leaveUnplayable = (): void => {
    leave();
    setUnplayable((was) => new Set([...was, current.id]));
  };

  const slots = computeVisorReelSlots(entries, index);
  const glowColor = resolveVisorGlowColor(current);
  const glowStyle: CSSProperties & { '--sp-glow-color'?: string } = {
    '--sp-glow-color': glowColor,
  };
  const hasPrev = index > 0;
  const hasNext = index < entries.length - 1;

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            stageRef.current?.focus({ preventScroll: true });
          }}
          onKeyDown={onKeyDown}
          onWheel={onWheel}
          className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto] bg-(--sp-canvas)/95 px-6 pt-4 pb-5 text-(--sp-ink-1) outline-none"
        >
          <header className="relative z-20 mx-auto flex w-full max-w-5xl items-center gap-3">
            <span className="font-mono text-xs font-medium text-(--sp-ink-2) tabular-nums" aria-live="polite">
              {index + 1} de {entries.length}
            </span>
            {current.mark === null ? null : (
              <Badge tone="neutral" className="shrink-0">
                {current.mark}
              </Badge>
            )}
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-[14px] font-semibold text-(--sp-ink-1)">
              {current.title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Cerrar el visor">
                <X aria-hidden />
              </Button>
            </DialogPrimitive.Close>
          </header>

          <div className="relative z-10 mx-auto grid min-h-0 w-full max-w-6xl grid-cols-[1fr_auto_1fr] items-center gap-6 py-4 max-md:grid-cols-1 max-md:grid-rows-[minmax(0,1fr)_auto]">
            <div className="col-start-2 flex size-full min-h-0 items-center justify-center max-md:col-start-1">
              <div
                style={glowStyle}
                className="sp-stage-glow relative flex h-full max-h-[min(calc(100dvh_-_11rem),760px)] items-center justify-center"
              >
                <div
                  className="sp-spatial-stage relative aspect-[9/16] h-full"
                  style={flat ? undefined : { transformStyle: 'preserve-3d' }}
                >
                  {slots.map((slot) => {
                    const isCenter = slot.offset === 0;
                    if (isCenter) {
                      const centerTransform = resolveCenterSlotTransform({
                        spatialTransform: slot.spatialTransform,
                        flat,
                        dragOffset,
                      });
                      return (
                        <div
                          key={slot.entry.id}
                          ref={stageRef}
                          tabIndex={-1}
                          role="group"
                          aria-roledescription="Short"
                          aria-label={slot.entry.title}
                          onPointerDown={onPointerDown}
                          onPointerMove={onPointerMove}
                          onPointerUp={onPointerUp}
                          onPointerCancel={onPointerCancel}
                          style={centerTransform ? { transform: centerTransform } : undefined}
                          className={cn(
                            'sp-spatial-layer relative z-20 size-full touch-none overflow-hidden rounded-[var(--sp-radius-modal)] border border-(--sp-hairline-strong) bg-(--sp-canvas) shadow-(--sp-rim-light) outline-none select-none',
                            DS_FOCUS_RING,
                          )}
                        >
                          {secondaryMediaActive ? (
                            <NeighborPoster entry={slot.entry} />
                          ) : (
                            <ActiveShort
                              key={slot.entry.item.playbackUrl}
                              entry={slot.entry}
                              muted={muted}
                              paused={paused}
                              onPausedChange={setPaused}
                              onUnplayable={leaveUnplayable}
                            />
                          )}
                          <PlatformLayerShapes layer={layer} />
                        </div>
                      );
                    }

                    return (
                      <button
                        key={slot.entry.id}
                        type="button"
                        aria-label={`Ver ${slot.entry.title}`}
                        onClick={() => onMove(slot.entry.id)}
                        style={flat ? undefined : { transform: slot.spatialTransform }}
                        className={cn(
                          'sp-spatial-layer absolute inset-0 z-10 overflow-hidden rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-shell) opacity-60 transition-opacity duration-200 hover:border-(--sp-hairline-strong) hover:opacity-90 max-md:hidden',
                          DS_FOCUS_RING,
                        )}
                      >
                        <NeighborPoster entry={slot.entry} />
                        <span aria-hidden className="pointer-events-none absolute inset-0 bg-black/35" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <VisorActions
              key={current.id}
              entry={current}
              onChange={onChange}
              onDeleted={leave}
              onSecondaryMediaChange={setSecondaryMediaActive}
              className="col-start-3 justify-self-start max-md:col-start-1 max-md:justify-self-center"
            />
          </div>

          <footer className="relative z-20 mx-auto flex w-full max-w-4xl flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              disabled={!hasPrev}
              aria-label="Short anterior"
              aria-keyshortcuts="ArrowLeft"
              onClick={() => step(-1)}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={paused ? 'Reproducir' : 'Pausar'}
              aria-keyshortcuts="Space"
              onClick={togglePaused}
            >
              {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label={muted ? 'Activar el sonido' : 'Silenciar'}
              aria-pressed={muted}
              aria-keyshortcuts="M"
              onClick={toggleMuted}
            >
              {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              disabled={!hasNext}
              aria-label="Short siguiente"
              aria-keyshortcuts="ArrowRight"
              onClick={() => step(1)}
            >
              <ChevronRight aria-hidden />
            </Button>
            <div className="ml-2">
              <PlatformLayerPicker value={layer} onChange={setLayer} />
            </div>
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ownsEvent(event: { target: EventTarget; currentTarget: Element }): boolean {
  return event.target instanceof Node && event.currentTarget.contains(event.target);
}

function NeighborPoster({ entry }: { entry: VisorEntry }): ReactNode {
  if (entry.item.posterUrl !== undefined) {
    return (
      <img
        src={entry.item.posterUrl}
        alt=""
        draggable={false}
        loading="lazy"
        decoding="async"
        className="size-full object-cover"
      />
    );
  }
  const map = entry.source.kind === 'demo' ? entry.source.video.map : '';
  if (map.trim() !== '' && map !== 'Unknown') {
    return <MapCover map={map} />;
  }
  return <ReelCover seed={entry.id} plain />;
}

type ActiveShortProps = {
  entry: VisorEntry;
  muted: boolean;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  onUnplayable: () => void;
};

function ActiveShort({ entry, muted, paused, onPausedChange, onUnplayable }: ActiveShortProps): ReactNode {
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const owner = useRef({});

  useEffect(() => {
    const video = videoRef.current;
    if (video !== null) video.muted = muted;
  }, [muted]);

  useEffect(() => {
    const video = videoRef.current;
    if (video === null) return undefined;
    if (paused) {
      video.pause();
      return undefined;
    }
    const release = claimMediaPlayback(owner.current, () => video.pause());
    let live = true;
    video.play().catch(() => {
      if (live) onPausedChange(true);
    });
    return () => {
      live = false;
      release();
    };
  }, [paused, onPausedChange]);

  const syncBar = useCallback((): void => {
    const video = videoRef.current;
    const bar = barRef.current;
    if (video !== null && bar !== null && video.duration > 0) {
      bar.style.transform = `scaleX(${video.currentTime / video.duration})`;
    }
  }, []);

  useEffect(() => {
    syncBar();
    if (paused) return undefined;
    let frame = 0;
    const draw = (): void => {
      syncBar();
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [paused, syncBar]);

  return (
    <>
      <video
        ref={videoRef}
        src={entry.item.playbackUrl}
        poster={entry.item.posterUrl}
        loop
        playsInline
        preload="auto"
        onPlay={() => onPausedChange(false)}
        onPause={() => {
          syncBar();
          onPausedChange(true);
        }}
        onTimeUpdate={syncBar}
        onLoadedMetadata={syncBar}
        onError={() => { if (entry.renderFailed) onUnplayable(); }}
        className="size-full object-cover"
      />
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
        <div ref={barRef} className="h-full origin-left scale-x-0 bg-(--sp-brand-pulse)" />
      </div>
    </>
  );
}
