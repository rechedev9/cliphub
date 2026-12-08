'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { apiFetch } from '@/lib/api/edition-fetch';
import type { ReplayVideoResult } from '@/lib/api/replay-video';
import type { Stroke } from '@/lib/api/spatial';
import { prettyMapName } from '@/lib/format';
import type { CentreRound } from '@/lib/replay/centre-round';
import { gifCaption, gifSpan, plantSecondsOf, replayGifFileName } from '@/lib/replay/replay-gif';
import type { GifSpan } from '@/lib/replay/replay-gif';
import type { Tramo } from '@/lib/replay/tramo';
import { timelineTick, type RoundTimeline, type TimelineEvent } from '@/lib/tactical-timeline';
import { framePainter, nextTask, type GifOverlay, type MapCapture } from './gif-export';
import type { ReplayVoice } from './use-replay-voice';

export type Mp4State =
  | { kind: 'idle' }
  | { kind: 'recording'; percent: number }
  | { kind: 'encoding' }
  | { kind: 'done'; message: string }
  | { kind: 'failed'; message: string };

export type ReplayMp4 = {
  state: Mp4State;
  busy: boolean;
  blocked: string | null;
  title: string;
  setTitle: (title: string) => void;
  note: string;
  setNote: (note: string) => void;
  includeVoice: boolean;
  setIncludeVoice: (on: boolean) => void;
  includeSubtitles: boolean;
  setIncludeSubtitles: (on: boolean) => void;
  hasVoice: boolean;
  hasSubtitles: boolean;
  start: () => void;
  cancel: () => void;
};

const MP4_FPS = 30;
const MP4_MAX_SECONDS = 120;
const MP4_MAX_SIDE = 720;

function mp4Size(box: { width: number; height: number }): { width: number; height: number; scale: number } {
  const maxDim = Math.max(1, box.width, box.height);
  const scale = Math.min(1, MP4_MAX_SIDE / maxDim);
  const roundEven = (n: number): number => {
    const v = Math.max(64, Math.round(n));
    return v % 2 === 0 ? v : v - 1;
  };
  return {
    width: roundEven(box.width * scale),
    height: roundEven(box.height * scale),
    scale,
  };
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) reject(new Error('No se pudo generar el fotograma JPEG.'));
        else resolve(blob);
      },
      'image/jpeg',
      0.92,
    );
  });
}

function downloadMp4(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function useReplayMp4(source: {
  enabled: boolean;
  captureRef: RefObject<MapCapture | null>;
  focused: CentreRound | null;
  multi: boolean;
  rounds: number;
  transport: RoundTimeline;
  events: readonly TimelineEvent[];
  tramo: Tramo;
  speed: number;
  draft: readonly Stroke[];
  voice: ReplayVoice;
  onStart: () => void;
}): ReplayMp4 {
  const { enabled, captureRef, focused, multi, rounds, transport, events, tramo, speed, draft, voice, onStart } = source;
  const [state, setState] = useState<Mp4State>({ kind: 'idle' });
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [includeVoice, setIncludeVoice] = useState(false);
  const [includeSubtitles, setIncludeSubtitles] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const hasVoice = voice.state.kind === 'ready' && voice.state.voice.present;
  const hasSubtitles = hasVoice && voice.state.kind === 'ready' && voice.state.voice.present && voice.state.voice.transcript?.state === 'ready';

  const freezeSeconds = multi || focused === null ? 0 : focused.timeline.freezeSeconds;
  const plantSeconds = plantSecondsOf(events);
  const span = useMemo<GifSpan | null>(
    () => (focused === null ? null : gifSpan({ tramo, freezeSeconds, durationSeconds: transport.durationSeconds, plantSeconds })),
    [focused, freezeSeconds, plantSeconds, tramo, transport.durationSeconds],
  );
  const rate = speed > 0 ? speed : 1;
  const playSeconds = span === null ? 0 : (span.to - span.from) / rate;

  let blocked: string | null = null;
  if (!enabled) blocked = 'Solo disponible en Studio.';
  else if (focused === null) blocked = 'El mapa todavía no se puede dibujar.';
  else if (multi) blocked = 'Desactiva Superponer para exportar un MP4 de esta ronda.';
  else if (span === null) blocked = 'El tramo queda fuera de esta ronda.';
  else if (playSeconds > MP4_MAX_SECONDS) blocked = `El MP4 admite hasta ${MP4_MAX_SECONDS} s.`;
  else if (![0.25, 0.5, 1, 2, 4].includes(rate)) blocked = 'Usa una velocidad de 0.25x, 0.5x, 1x, 2x o 4x.';

  const busy = state.kind === 'recording' || state.kind === 'encoding';

  const start = useCallback(() => {
    if (busy || !enabled) return;
    const capture = captureRef.current;
    if (capture === null || focused === null || span === null || blocked !== null) {
      setState({ kind: 'failed', message: blocked ?? 'El mapa todavía no se puede dibujar.' });
      return;
    }
    const fromTick = timelineTick(focused.timeline, span.from);
    const toTick = timelineTick(focused.timeline, span.to);
    if (toTick <= fromTick) {
      setState({ kind: 'failed', message: 'El tramo es demasiado corto para exportar MP4.' });
      return;
    }
    const roundsLabel = `R${focused.round.number}`;
    const fileName = replayGifFileName({
      map: prettyMapName(focused.doc.demo.map),
      teams: focused.doc.teams.map((team) => team.name || team.key),
      rounds: roundsLabel,
      span,
      freezeSeconds,
    }).replace(/\.gif$/i, '.mp4');

    const count = Math.max(1, Math.min(MP4_MAX_SECONDS * MP4_FPS, Math.round(playSeconds * MP4_FPS)));
    const size = mp4Size(capture.box);
    const shownDraft = [...draft];
    const overlay: GifOverlay = {
      strokesAt: () => shownDraft,
      captionAt: (seconds) => gifCaption({ rounds: roundsLabel, events, seconds, freezeSeconds }),
    };
    const painter = framePainter({ capture, overlay, size });
    const controller = new AbortController();
    abortRef.current = controller;
    onStart();
    setState({ kind: 'recording', percent: 0 });

    void (async () => {
      try {
        const form = new FormData();
        const spec = {
          fps: MP4_FPS,
          width: size.width,
          height: size.height,
          speed: rate,
          include_voice: hasVoice && includeVoice,
          include_subtitles: hasSubtitles && includeSubtitles,
          title: title.trim(),
          note: note.trim(),
          offset_ms: hasVoice ? voice.offsetMs : undefined,
          segments: [
            {
              round: focused.round.number,
              from_tick: fromTick,
              to_tick: toTick,
              frames: count,
              voice_to_tick: voice.freezeOnly ? Math.max(fromTick, focused.round.tick_freeze_end) : 0,
            },
          ],
        };
        form.append('spec', JSON.stringify(spec));

        let lastYield = performance.now();
        for (let i = 0; i < count; i++) {
          if (controller.signal.aborted) return;
          const seconds = span.from + (i / MP4_FPS) * rate;
          painter.paint(seconds);
          const jpeg = await canvasToJpeg(painter.canvas);
          form.append('frame', jpeg, `frame-${i}.jpg`);
          const percent = Math.floor(((i + 1) / count) * 100);
          setState({ kind: 'recording', percent });
          if (performance.now() - lastYield >= 30) {
            await nextTask();
            lastYield = performance.now();
          }
        }
        if (controller.signal.aborted) return;
        setState({ kind: 'encoding' });

        const response = await apiFetch(`/api/library/matches/${encodeURIComponent(focused.matchId)}/replay-video`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          setState({ kind: 'failed', message: text || 'No se pudo codificar el MP4.' });
          return;
        }
        const created: ReplayVideoResult = await response.json();
        const fileRes = await apiFetch(`/api/library/replay-videos/${encodeURIComponent(created.video_id)}`, {
          signal: controller.signal,
        });
        if (!fileRes.ok) {
          setState({ kind: 'failed', message: 'El MP4 se generó, pero no se pudo descargar.' });
          return;
        }
        const blob = await fileRes.blob();
        downloadMp4(blob, fileName);
        setState({ kind: 'done', message: `MP4 guardado: ${fileName}` });
      } catch {
        if (controller.signal.aborted) {
          setState({ kind: 'idle' });
          return;
        }
        setState({ kind: 'failed', message: 'No se pudo exportar el MP4.' });
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    })();
  }, [
    blocked,
    busy,
    captureRef,
    draft,
    enabled,
    events,
    focused,
    freezeSeconds,
    hasSubtitles,
    hasVoice,
    includeSubtitles,
    includeVoice,
    note,
    onStart,
    playSeconds,
    rate,
    span,
    title,
    voice.freezeOnly,
    voice.offsetMs,
  ]);

  const cancel = useCallback(() => abortRef.current?.abort(), []);
  void rounds;

  return {
    state,
    busy,
    blocked,
    title,
    setTitle,
    note,
    setNote,
    includeVoice,
    setIncludeVoice,
    includeSubtitles,
    setIncludeSubtitles,
    hasVoice,
    hasSubtitles,
    start,
    cancel,
  };
}
