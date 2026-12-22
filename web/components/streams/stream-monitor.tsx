'use client';

import { useEffect, useId, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { Pause, Play, Repeat } from 'lucide-react';
import type { NormalizedRect } from '@/lib/api/streams';
import { PLAYBACK_STATUS, type PlaybackStatus } from '@/lib/playback-session';
import { STREAM_PLAYBACK_MODE, type StreamPlaybackMode } from '@/lib/stream-playback';
import { formatStreamClock } from '@/lib/streams/plan';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ds/button';
import { Slider } from '@/components/ds/slider';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { CropPicker } from '@/components/streams/crop-picker';
import { Kbd } from '@/components/streams/kbd';
import { StreamPreview } from '@/components/streams/stream-preview';
import { streamVariantMeta } from '@/lib/api/streams';
import { StreamFrameCanvas, useStreamFrame } from '@/components/streams/stream-frame-session';

const DEFAULT_MONITOR_HEIGHT = 460;

type MonitorStyle = CSSProperties & Record<'--monitor-height', string>;

export type StreamCropEditor = { rect: NormalizedRect; gameplay?: boolean; disabled: boolean; onChange: (rect: NormalizedRect) => void };

export function StreamMonitor({
  preview,
  cropEditor,
  elapsedSeconds,
  playbackDuration,
  playing,
  status,
  canPlay,
  previewError,
  mode,
  loop,
  onModeChange,
  onLoopChange,
  onTogglePlay,
  onRetry,
  hasSelection,
  clipCount,
  watching,
  playShortcut,
}: {
  preview: ComponentProps<typeof StreamPreview>;
  cropEditor?: StreamCropEditor;
  elapsedSeconds: number;
  playbackDuration: number;
  playing: boolean;
  status: PlaybackStatus;
  canPlay: boolean;
  previewError: string | null;
  mode: StreamPlaybackMode;
  loop: boolean;
  onModeChange: (mode: StreamPlaybackMode) => void;
  onLoopChange: (loop: boolean) => void;
  onTogglePlay: () => void;
  onRetry: () => void;
  hasSelection: boolean;
  clipCount: number;
  watching?: string;
  playShortcut?: string;
}): ReactNode {
  const { hasFrame } = useStreamFrame();
  const sizeId = useId();
  const [guides, setGuides] = useState(false);
  const [large, setLarge] = useState(false);
  const [monitorHeight, setMonitorHeight] = useState<number | null>(null);
  const viewsRef = useRef<HTMLDivElement>(null);
  const [fittedHeight, setFittedHeight] = useState(DEFAULT_MONITOR_HEIGHT);
  const monitorStyle: MonitorStyle = { '--monitor-height': `${monitorHeight ?? DEFAULT_MONITOR_HEIGHT}px` };
  useEffect(() => {
    const views = viewsRef.current;
    if (views === null || monitorHeight !== null) return;
    const observer = new ResizeObserver(() => setFittedHeight(views.clientHeight));
    observer.observe(views);
    return () => observer.disconnect();
  }, [monitorHeight]);

  const playLabel = {
    [STREAM_PLAYBACK_MODE.source]: 'Reproducir vídeo original',
    [STREAM_PLAYBACK_MODE.selected]: 'Reproducir este Short',
    [STREAM_PLAYBACK_MODE.sequence]: 'Reproducir todos los Shorts',
  }[mode];
  const statusLabels: Partial<Record<PlaybackStatus, string>> = {
    [PLAYBACK_STATUS.loading]: 'Cargando vídeo...',
    [PLAYBACK_STATUS.buffering]: 'Esperando vídeo...',
    [PLAYBACK_STATUS.seeking]: 'Buscando posición...',
  };
  const statusLabel = statusLabels[status];
  const cropLabel = cropEditor?.gameplay ? 'Encuadre del juego · 9:16' : 'Selecciona la cámara en el original';
  const notices = (
    <>
      {statusLabel ? (
        <p role="status" className="shrink-0 text-xs text-(--sp-ink-3)">
          {statusLabel}
        </p>
      ) : null}
      {previewError ? (
        <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-(--sp-danger)">
          <p>{previewError}</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      ) : null}
    </>
  );

  if (watching !== undefined) {
    return (
      <StageMonitor
        aspect="16:9"
        interactiveTilt={false}
        title="Monitor de corte"
        subtitle={watching}
        footer={
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button variant="primary" size="sm" disabled={!canPlay} onClick={onTogglePlay}>
                {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
                {playing ? 'Pausar' : 'Reproducir'}
              </Button>
              <p className="min-w-0 truncate text-xs text-(--sp-ink-2)">
                Estás viendo: <strong className="text-(--sp-ink-1)">{watching}</strong>
              </p>
              <output aria-label="Tiempo de reproducción" className="ml-auto text-xs tabular-nums text-(--sp-ink-2)">
                {formatStreamClock(elapsedSeconds)} / {formatStreamClock(playbackDuration)}
              </output>
            </div>
            {notices}
          </div>
        }
      >
        <div className="relative size-full overflow-hidden bg-black">
          <StreamFrameCanvas mode="contain" className="size-full" />
          {!hasFrame ? (
            <div
              role={previewError ? 'alert' : 'status'}
              className="absolute inset-0 z-10 flex items-center justify-center bg-(--sp-surface-shell) px-4 text-center text-xs text-(--sp-ink-2)"
            >
              {previewError ? 'Vista previa no disponible. Usa Reintentar para cargarla.' : 'Cargando el primer fotograma...'}
            </div>
          ) : null}
        </div>
      </StageMonitor>
    );
  }

  return (
    <StageMonitor
      aspect="auto"
      interactiveTilt={false}
      headerActions={
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant={guides ? 'secondary' : 'ghost'} aria-pressed={guides} onClick={() => setGuides(!guides)} title="Tercios y zona segura orientativa para Shorts">
            Guías
          </Button>
          <Button size="sm" variant={large ? 'secondary' : 'ghost'} aria-pressed={large} onClick={() => setLarge(!large)}>
            {large ? 'Comparar' : 'Ampliar'}
          </Button>
        </div>
      }
      title={cropEditor ? 'Encuadre y vista del Short' : 'Vista previa del Short'}
      footer={
        <div className="flex flex-col gap-2">
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
            <Button variant="secondary" size="sm" disabled={!canPlay} aria-keyshortcuts={playShortcut ? 'Space' : undefined} onClick={onTogglePlay}>
              {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
              {playing ? 'Pausar' : playLabel}
              {playShortcut ? <Kbd>{playShortcut}</Kbd> : null}
            </Button>
            <Button variant={loop ? 'primary' : 'ghost'} size="icon-sm" aria-label="Repetir reproducción" aria-pressed={loop} onClick={() => onLoopChange(!loop)}>
              <Repeat aria-hidden />
            </Button>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Qué reproducir">
              <Button variant={mode === STREAM_PLAYBACK_MODE.source ? 'secondary' : 'ghost'} size="sm" aria-pressed={mode === STREAM_PLAYBACK_MODE.source} onClick={() => onModeChange(STREAM_PLAYBACK_MODE.source)}>
                Vídeo original
              </Button>
              <Button variant={mode === STREAM_PLAYBACK_MODE.selected ? 'secondary' : 'ghost'} size="sm" disabled={!hasSelection} aria-pressed={mode === STREAM_PLAYBACK_MODE.selected} onClick={() => onModeChange(STREAM_PLAYBACK_MODE.selected)}>
                Short seleccionado
              </Button>
              {clipCount > 1 ? (
                <Button variant={mode === STREAM_PLAYBACK_MODE.sequence ? 'secondary' : 'ghost'} size="sm" aria-pressed={mode === STREAM_PLAYBACK_MODE.sequence} onClick={() => onModeChange(STREAM_PLAYBACK_MODE.sequence)}>
                  Todos los Shorts
                </Button>
              ) : null}
            </div>
            <output aria-label="Tiempo de reproducción" className="ml-auto text-xs tabular-nums text-(--sp-ink-2)">
              {formatStreamClock(elapsedSeconds)} / {formatStreamClock(playbackDuration)}
            </output>
            <label htmlFor={sizeId} className="flex items-center gap-2 text-xs text-(--sp-ink-3)">
              Tamaño de vista previa
              <Slider
                id={sizeId}
                min={280}
                max={640}
                step={20}
                value={monitorHeight ?? fittedHeight}
                onChange={(event) => setMonitorHeight(Number(event.target.value))}
                className="w-24"
              />
            </label>
          </div>
          {notices}
        </div>
      }
    >
      <div className="p-3">
        <div
          ref={viewsRef}
          data-slot="stream-monitor-views"
          style={large ? { ...monitorStyle, gridTemplateColumns: '1fr', height: '62dvh' } : monitorStyle}
          className={cn(
            'relative grid items-center gap-4 max-sm:shrink-0 max-sm:grid-cols-1 sm:min-h-[280px] sm:h-[min(var(--monitor-height),55dvh)] sm:grid-cols-[minmax(0,1fr)_minmax(120px,0.6fr)]',
          )}
        >
          <div className={cn('flex min-h-0 min-w-0 flex-col self-stretch max-sm:h-[42dvh]', large && 'hidden')}>
            <p className="mb-2 text-xs font-semibold text-(--sp-ink-2)">
              {cropEditor ? cropLabel : 'Vídeo original'}
            </p>
            {cropEditor ? (
              <CropPicker {...cropEditor} />
            ) : (
              <div className="relative min-h-0 flex-1 overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-black">
                <StreamFrameCanvas mode="contain" className="size-full" />
              </div>
            )}
            {cropEditor ? (
              <p className="mt-2 text-xs text-(--sp-ink-2)">
                {cropEditor.gameplay ? 'Arrastra el marco o usa las flechas para centrar la acción.' : 'Arrastra el marco y su esquina. También puedes usar las flechas.'}
              </p>
            ) : null}
          </div>
          <div className="flex min-h-0 min-w-0 flex-col items-center self-stretch max-sm:h-[42dvh]">
            <p className="mb-2 text-xs font-semibold text-(--sp-ink-2)">{guides ? 'Zona segura orientativa' : 'Vista del Short'}</p>
            <div data-slot="stream-output-container" className="flex min-h-0 w-full flex-1 items-start justify-center [container-type:size]">
              <div className={cn('relative shrink-0', streamVariantMeta(preview.variant).landscape ? 'aspect-video w-[min(100cqw,177.78cqh)]' : 'aspect-[9/16] w-[min(100cqw,56.25cqh)]')}>
                <StreamPreview {...preview} className="size-full" />
                {guides ? (
                  <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 size-full" viewBox="0 0 90 160" fill="none" stroke="white" strokeWidth=".5">
                    <path d="M30 0V160M60 0V160M0 53.33H90M0 106.67H90" opacity=".65" />
                    <path d="M45 77V83M42 80H48" />
                    <rect x="5" y="12" width="70" height="114" rx="1" strokeDasharray="2 1" />
                  </svg>
                ) : null}
              </div>
            </div>
          </div>
          {!hasFrame ? (
            <div
              role={previewError ? 'alert' : 'status'}
              className="absolute inset-0 z-10 flex items-center justify-center rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell) px-4 text-center text-xs text-(--sp-ink-2)"
            >
              {previewError ? 'Vista previa no disponible. Usa Reintentar para cargarla.' : 'Cargando el primer fotograma...'}
            </div>
          ) : null}
        </div>
      </div>
    </StageMonitor>
  );
}
