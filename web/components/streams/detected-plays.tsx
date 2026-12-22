'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Crosshair, Mic, SlidersHorizontal } from 'lucide-react';
import {
  streamsApi,
  type StreamClipRange,
  type StreamPlay,
  type StreamPlayScan,
  type StreamVoiceSettings,
} from '@/lib/api/streams';
import { detectionNote, detectionSettingsChanged, scanVoiceSettings, shoutOptions } from '@/lib/streams/detection';
import { bulkAddLabel, bulkAddPlays, playRowAction, playTimeLabel, topPlayIds } from '@/lib/streams/moments';
import { nearestScrollTop } from '@/lib/streams/list-scroll';
import { errorMessage, formatStreamClock } from '@/lib/streams/plan';
import { createSlotPool } from '@/lib/streams/slot-pool';
import { playNumbers } from '@/lib/streams/timeline';
import { isVoiceOnly, orderPlays, playMoment, rankPlays, type PlayOrder } from '@/lib/streams/plays';
import { MOMENTS_KEY } from '@/lib/streams/moments-keys';
import { withoutWarmup } from '@/lib/streams/warmup';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useStartStreamPlayScanMutation } from '@/lib/studio-query/use-streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { cn } from '@/lib/utils';
import { Kbd } from '@/components/streams/kbd';
import { useSeen } from '@/components/streams/use-seen';
import { useIgnoreWarmup, WarmupSwitch } from '@/components/streams/warmup-switch';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ProgressBar } from '@/components/ds/progress-bar';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Switch } from '@/components/ds/switch';

const POLL_MS = 2000;
const NO_PLAYS: readonly StreamPlay[] = [];
const THUMB_SLOTS = createSlotPool(3);
const THUMB_SIZE = { width: 160, height: 90 } as const;
const ORDER_OPTIONS: readonly { value: PlayOrder; label: string }[] = [
  { value: 'best', label: 'Mejores primero' },
  { value: 'time', label: 'Por tiempo' },
];
const SETTINGS_ID = 'stream-detection-settings';

function DetectionSettings({
  value,
  note,
  disabled,
  onChange,
  children,
}: {
  value: StreamVoiceSettings;
  note: string | null;
  disabled: boolean;
  onChange: (next: StreamVoiceSettings) => void;
  children?: ReactNode;
}): ReactNode {
  return (
    <div
      id={SETTINGS_ID}
      className="flex flex-col gap-3 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-card) p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="flex flex-col gap-0.5">
          <span id="voice-peaks-label" className="text-xs font-semibold text-(--sp-ink-1)">
            Incluir picos de voz
          </span>
          <span className="text-xs text-(--sp-ink-3)">Jugadas en las que gritas, aunque no haya kill.</span>
        </span>
        <Switch
          checked={value.enabled}
          disabled={disabled}
          aria-labelledby="voice-peaks-label"
          onCheckedChange={(enabled) => onChange({ ...value, enabled })}
        />
      </div>
      {value.enabled ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex flex-col gap-0.5">
            <span className="text-xs font-semibold text-(--sp-ink-1)">Cuánto tienes que gritar</span>
            <span className="text-xs text-(--sp-ink-3)">Con «Poco» salen más picos de voz.</span>
          </span>
          <SegmentedControl
            aria-label="Cuánto tienes que gritar"
            size="sm"
            value={String(value.sensitivity)}
            options={shoutOptions(value.sensitivity).map((opt) => ({
              value: opt.value,
              label: opt.label,
              disabled,
            }))}
            onValueChange={(next) => onChange({ ...value, sensitivity: Number(next) })}
          />
        </div>
      ) : null}
      {note ? <p className="text-xs text-(--sp-ink-3)">{note}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-(--sp-ink-3)">Cambiar esto no toca los momentos que ya has elegido.</span>
        {children}
      </div>
    </div>
  );
}

function drawCover(canvas: HTMLCanvasElement, video: HTMLVideoElement): boolean {
  const context = canvas.getContext('2d');
  const { videoWidth, videoHeight } = video;
  if (!context || videoWidth <= 0 || videoHeight <= 0) return false;
  const scale = Math.max(canvas.width / videoWidth, canvas.height / videoHeight);
  const width = canvas.width / scale;
  const height = canvas.height / scale;
  context.drawImage(video, (videoWidth - width) / 2, (videoHeight - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
  return true;
}

function PlayThumb({ jobId, play, number }: { jobId: string; play: StreamPlay; number: number }): ReactNode {
  const { ref, seen } = useSeen<HTMLSpanElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<'waiting' | 'ready' | 'failed'>('waiting');
  const [granted, setGranted] = useState(false);
  const capturing = seen && phase === 'waiting';
  useEffect(() => {
    if (!capturing) return;
    return THUMB_SLOTS.request(() => setGranted(true));
  }, [capturing]);
  const finish = (video: HTMLVideoElement, next: 'ready' | 'failed') => {
    video.removeAttribute('src');
    video.load();
    setPhase(next);
  };
  const Icon = isVoiceOnly(play) ? Mic : Crosshair;
  return (
    <span ref={ref} className="relative block aspect-video w-20 shrink-0 overflow-hidden rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)">
      <canvas
        ref={canvasRef}
        width={THUMB_SIZE.width}
        height={THUMB_SIZE.height}
        aria-hidden
        className={cn('size-full', phase !== 'ready' && 'invisible')}
      />
      {capturing && granted ? (
        <video
          src={streamsApi.sourceUrl(jobId)}
          preload="metadata"
          muted
          playsInline
          aria-hidden
          className="absolute inset-0 size-full opacity-0"
          onLoadedMetadata={(event) => {
            event.currentTarget.currentTime = playMoment(play);
          }}
          onSeeked={(event) => {
            const canvas = canvasRef.current;
            finish(event.currentTarget, canvas && drawCover(canvas, event.currentTarget) ? 'ready' : 'failed');
          }}
          onError={(event) => finish(event.currentTarget, 'failed')}
        />
      ) : null}
      <span
        aria-hidden
        className="absolute bottom-1 left-1 flex h-5 items-center gap-0.5 rounded-[var(--sp-radius-control)] bg-(--sp-surface-shell)/80 px-1 text-[11px] font-semibold tabular-nums text-(--sp-ink-1)"
      >
        <Icon className="size-3" />
        {number}
      </span>
    </span>
  );
}

function PlayRow({
  jobId,
  play,
  number,
  clips,
  top,
  active,
  disabled,
  onAdd,
  onWatch,
  onJump,
}: {
  jobId: string;
  play: StreamPlay;
  number: number;
  clips: readonly StreamClipRange[];
  top: boolean;
  active: boolean;
  disabled: boolean;
  onAdd: (plays: StreamPlay[]) => void;
  onWatch: (play: StreamPlay) => void;
  onJump: (clip: StreamClipRange) => void;
}): ReactNode {
  const action = playRowAction(clips, play);
  const loud = !isVoiceOnly(play) && (play.voice_seconds?.length ?? 0) > 0;
  const rowRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const row = rowRef.current;
    const list = row?.parentElement;
    if (!active || !row || !list) return;
    const rowBox = row.getBoundingClientRect();
    const itemTop = rowBox.top - list.getBoundingClientRect().top + list.scrollTop;
    const next = nearestScrollTop({ itemTop, itemBottom: itemTop + rowBox.height, scrollTop: list.scrollTop, viewHeight: list.clientHeight });
    if (next !== null) list.scrollTop = next;
  }, [active]);
  return (
    <li
      ref={rowRef}
      className={cn(
        'flex items-center gap-2 rounded-[var(--sp-radius-control)] px-1.5 py-1.5 transition-colors',
        active && 'bg-(--sp-surface-elevated)',
      )}
    >
      <button
        type="button"
        aria-pressed={active}
        data-play-row={play.id}
        aria-label={`Ver jugada ${number}: ${play.label}, ${formatStreamClock(play.start_seconds)}`}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-[var(--sp-radius-control)] text-left text-(--sp-ink-1) hover:text-white"
        onClick={() => onWatch(play)}
      >
        <PlayThumb jobId={jobId} play={play} number={number} />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
            <span className="truncate">{play.label}</span>
            {top ? (
              <Badge tone="warning" size="sm">
                Top
              </Badge>
            ) : null}
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11px] tabular-nums text-(--sp-ink-3)">
            {playTimeLabel(play)}
            {loud ? (
              <span className="inline-flex items-center gap-1">
                · <Mic aria-hidden className="size-3" /> con voz
              </span>
            ) : null}
            {play.marked ? <span>· Voz muy alta</span> : null}
          </span>
        </span>
      </button>
      {action.kind === 'jump' ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          className="shrink-0 text-(--sp-success)"
          aria-keyshortcuts={active ? 'Enter' : undefined}
          onClick={() => onJump(action.clip)}
        >
          <Check aria-hidden />
          En tus momentos
          {active ? <Kbd>{MOMENTS_KEY.add}</Kbd> : null}
        </Button>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled}
          className="shrink-0"
          aria-keyshortcuts={active ? 'Enter' : undefined}
          onClick={() => onAdd([play])}
        >
          Añadir
          {active ? <Kbd>{MOMENTS_KEY.add}</Kbd> : null}
        </Button>
      )}
    </li>
  );
}

export function StreamDetectedPlays({
  jobId,
  vod,
  clips,
  disabled,
  activePlayId,
  order,
  onOrderChange,
  onAdd,
  onWatch,
  onJump,
  onPlaysShown,
}: {
  jobId: string;
  vod: boolean;
  clips: readonly StreamClipRange[];
  disabled: boolean;
  activePlayId: string | null;
  order: PlayOrder;
  onOrderChange: (order: PlayOrder) => void;
  onAdd: (plays: StreamPlay[]) => void;
  onWatch: (play: StreamPlay) => void;
  onJump: (clip: StreamClipRange) => void;
  onPlaysShown: (plays: readonly StreamPlay[]) => void;
}): ReactNode {
  const queryClient = useQueryClient();
  const { windowActive, captureActive } = useStudioActivity();
  const startScanMutation = useStartStreamPlayScanMutation();
  const [voice, setVoice] = useState<StreamVoiceSettings>(() => scanVoiceSettings(undefined));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const voiceSynced = useRef(false);
  const autoStarted = useRef(false);
  const [ignoreWarmup, setIgnoreWarmup] = useIgnoreWarmup();

  const playsQuery = useQuery<StreamPlayScan>({
    queryKey: studioQueryKeys.streams.plays(jobId),
    queryFn: () => streamsApi.getPlays(jobId),
    refetchInterval: (query) => {
      if (!windowActive || query.state.data?.status !== 'running') return false;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : POLL_MS;
    },
  });

  const scan = playsQuery.data ?? null;
  const running = scan?.status === 'running';
  let requestError: string | null = null;
  if (playsQuery.error) {
    requestError = errorMessage(playsQuery.error, 'No pudimos buscar jugadas. Vuelve a intentarlo.');
  } else if (startScanMutation.error) {
    requestError = errorMessage(startScanMutation.error, 'No pudimos buscar jugadas. Vuelve a intentarlo.');
  }

  useEffect(() => {
    if (scan?.voice && !voiceSynced.current) {
      voiceSynced.current = true;
      setVoice(scanVoiceSettings(scan.voice));
    }
  }, [scan]);

  const start = () => {
    voiceSynced.current = true;
    startScanMutation.mutate(
      { jobId, voice },
      {
        onSuccess: (started) => {
          queryClient.setQueryData(studioQueryKeys.streams.plays(jobId), started);
        },
      },
    );
  };

  useEffect(() => {
    if (!vod || disabled || scan?.status !== 'idle' || autoStarted.current) return;
    autoStarted.current = true;
    start();
  });

  const foundPlays = scan?.status === 'done' ? scan.plays : NO_PLAYS;
  const { plays: shownPlays, leftOut } = useMemo(() => withoutWarmup(foundPlays, ignoreWarmup), [foundPlays, ignoreWarmup]);
  useEffect(() => onPlaysShown(shownPlays), [shownPlays, onPlaysShown]);

  const ranked = orderPlays(shownPlays, order);
  const numbers = playNumbers(ranked);
  const tops = topPlayIds(ranked);
  const open = bulkAddPlays(clips, rankPlays(ranked));
  const hasKills = ranked.some((play) => !isVoiceOnly(play));
  const voiceChanged = detectionSettingsChanged(scan?.voice, voice);
  const note = detectionNote(scan?.voice);
  const settingsButton = (
    <Button
      variant="ghost"
      size="sm"
      aria-expanded={settingsOpen}
      aria-controls={SETTINGS_ID}
      onClick={() => setSettingsOpen((current) => !current)}
    >
      <SlidersHorizontal aria-hidden />
      Ajustes de detección
    </Button>
  );

  return (
    <section
      aria-label="Jugadas"
      className="flex min-h-0 min-w-0 flex-col gap-3 rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-shell) p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm font-semibold text-(--sp-ink-1)">
          Jugadas
          {scan?.status === 'done' && ranked.length > 0 ? (
            <span className="ml-1.5 tabular-nums text-(--sp-ink-3)">{ranked.length}</span>
          ) : null}
        </h3>
        {scan?.status === 'done' && hasKills ? (
          <Button variant="primary" size="sm" disabled={disabled || open.length === 0} onClick={() => onAdd(open)}>
            {bulkAddLabel(open.length)}
          </Button>
        ) : null}
      </div>

      {scan === null && !requestError ? <p className="text-xs text-(--sp-ink-3)">Comprobando...</p> : null}

      {scan?.status === 'idle' && !requestError ? (
        <>
          <p className="text-xs text-(--sp-ink-2)">
            Busca tus kills en la kill feed de CS2 y las veces que subes la voz. Luego eliges qué jugadas añadir a tus momentos.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" disabled={disabled || startScanMutation.isPending} onClick={start}>
              Buscar jugadas
            </Button>
            {settingsButton}
          </div>
          {settingsOpen ? <DetectionSettings value={voice} note={null} disabled={disabled} onChange={setVoice} /> : null}
        </>
      ) : null}

      {running ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-(--sp-ink-2)" aria-live="polite">
            Buscando jugadas · {Math.round((scan?.progress ?? 0) * 100)} %
          </p>
          <ProgressBar tone="brand" size="sm" value={(scan?.progress ?? 0) * 100} />
          <p className="text-xs text-(--sp-ink-3)">Mientras tanto puedes ver el vídeo y marcar momentos a mano.</p>
        </div>
      ) : null}

      {scan?.status === 'done' && foundPlays.length > 0 ? (
        <WarmupSwitch
          ignore={ignoreWarmup}
          leftOut={leftOut}
          checked={scan.warmup_checked === true}
          disabled={disabled}
          onChange={setIgnoreWarmup}
        />
      ) : null}
      {scan?.status === 'done' && ignoreWarmup && scan.warmup_checked !== true && foundPlays.length > 0 ? (
        <Button variant="secondary" size="sm" disabled={disabled || startScanMutation.isPending} onClick={start}>
          Volver a buscar
        </Button>
      ) : null}

      {scan?.status === 'done' && foundPlays.length === 0 ? (
        <p className="text-xs text-(--sp-ink-2)">
          No hemos detectado kills en la kill feed (debe verse arriba a la derecha) ni picos de voz. Puedes marcar tus momentos a mano con «Marcar momento aquí».
        </p>
      ) : null}

      {scan?.status === 'done' ? (
        <div className="flex flex-wrap items-center gap-2">
          {ranked.length > 1 ? (
            <>
              <span className="text-xs text-(--sp-ink-3)">Orden</span>
              <SegmentedControl
                aria-label="Orden de las jugadas"
                size="sm"
                value={order}
                options={ORDER_OPTIONS}
                onValueChange={onOrderChange}
              />
            </>
          ) : null}
          <span className="ml-auto">{settingsButton}</span>
        </div>
      ) : null}

      {scan?.status === 'done' && settingsOpen ? (
        <DetectionSettings value={voice} note={note} disabled={disabled} onChange={setVoice}>
          {voiceChanged ? (
            <Button variant="secondary" size="sm" disabled={disabled || startScanMutation.isPending} onClick={start}>
              Volver a buscar
            </Button>
          ) : null}
        </DetectionSettings>
      ) : null}

      {scan?.status === 'done' && ranked.length > 0 ? (
        <ul aria-label="Lista de jugadas" className="flex min-h-0 flex-col divide-y divide-(--sp-hairline) overflow-y-auto">
          {ranked.map((play) => (
            <PlayRow
              key={play.id}
              jobId={jobId}
              play={play}
              number={numbers.get(play.id) ?? 0}
              clips={clips}
              top={tops.has(play.id)}
              active={play.id === activePlayId}
              disabled={disabled}
              onAdd={onAdd}
              onWatch={onWatch}
              onJump={onJump}
            />
          ))}
        </ul>
      ) : null}

      {scan?.status === 'failed' || requestError ? (
        <div className="flex flex-col gap-2">
          <p role="alert" className="text-xs text-(--sp-danger)">
            {requestError ?? scan?.error ?? 'No pudimos buscar jugadas.'}
          </p>
          <Button variant="secondary" size="sm" disabled={disabled || startScanMutation.isPending} onClick={start}>
            Volver a buscar
          </Button>
        </div>
      ) : null}
    </section>
  );
}
