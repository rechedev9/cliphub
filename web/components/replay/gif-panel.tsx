'use client';

import { useState, type ReactNode } from 'react';
import { Clapperboard, Film, X } from 'lucide-react';
import { currentEdition } from '@/lib/edition-routes';
import { formatRate } from '@/lib/format';
import { tramoLabel } from '@/lib/replay/tramo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { TramoBar } from './tramo-bar';
import type { TramoControl } from '@/lib/replay/tramo';
import type { GifState, ReplayGif } from './use-replay-gif';
import type { Mp4State, ReplayMp4 } from './use-replay-mp4';

function stateLine(state: GifState): string | null {
  if (state.kind === 'picking') return 'Elige dónde guardarlo…';
  if (state.kind === 'recording') return `Creando el GIF… ${state.percent} %`;
  if (state.kind === 'saving') return 'Guardando el GIF…';
  if (state.kind === 'done' || state.kind === 'failed') return state.message;
  return null;
}

function mp4StateLine(state: Mp4State): string | null {
  if (state.kind === 'recording') return `Preparando fotogramas del MP4… ${state.percent} %`;
  if (state.kind === 'encoding') return 'Codificando MP4 con FFmpeg…';
  if (state.kind === 'done' || state.kind === 'failed') return state.message;
  return null;
}

/**
 * The export row under the map: the tramo (its own track for one round, the timeline's when superposed),
 * how long it lasts, and the GIF recording with its progress.
 */
export function GifPanel({
  gif,
  mp4,
  tramo,
  multi,
  speed,
  onClose,
}: {
  gif: ReplayGif;
  mp4?: ReplayMp4;
  tramo: TramoControl;
  multi: boolean;
  speed: number;
  onClose: () => void;
}): ReactNode {
  const [mp4OptionsOpen, setMp4OptionsOpen] = useState(false);
  const desktop = currentEdition() === 'desktop' && mp4 !== undefined;
  const busy = gif.busy || (mp4?.busy ?? false);
  const line = mp4 && mp4.state.kind !== 'idle' ? mp4StateLine(mp4.state) : stateLine(gif.state);
  const failed = gif.state.kind === 'failed' || mp4?.state.kind === 'failed';
  let summary = gif.blocked ?? `${Math.max(1, Math.round(gif.seconds))} s${speed === 1 ? '' : ` a ${formatRate(speed)}`}, con el encuadre, las capas y el dibujo que ves.`;
  if (multi && gif.blocked === null) summary = `${tramoLabel(tramo.tramo)} · ${summary}`;
  let percent: number | null = null;
  if (mp4?.state.kind === 'recording') percent = mp4.state.percent;
  else if (gif.state.kind === 'recording') percent = gif.state.percent;
  return (
    <section
      aria-label="Exportar el tramo"
      className="flex shrink-0 flex-col gap-1.5 border-t border-border-subtle bg-surface-1 px-2 py-1.5"
    >
      {multi ? null : <TramoBar tramo={tramo.tramo} onChange={tramo.onChange} />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="min-w-[10rem] flex-1 text-meta text-fg-2">{summary}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {busy ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={mp4?.busy ? mp4.cancel : gif.cancel}
              disabled={gif.busy ? gif.state.kind !== 'recording' : mp4?.state.kind !== 'recording'}
            >
              Cancelar
            </Button>
          ) : (
            <>
              <Button type="button" size="xs" variant="outline" onClick={gif.start} disabled={gif.blocked !== null} title="Grabar el GIF del tramo (G)">
                <Film aria-hidden />
                Grabar GIF
              </Button>
              {desktop ? (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    onClick={mp4.start}
                    disabled={mp4.blocked !== null}
                    title={mp4.blocked ?? 'Exportar este tramo en MP4 con títulos, voz y subtítulos'}
                  >
                    <Clapperboard aria-hidden />
                    Exportar MP4
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-expanded={mp4OptionsOpen}
                    onClick={() => setMp4OptionsOpen((open) => !open)}
                  >
                    {mp4OptionsOpen ? 'Ocultar texto/voz' : 'Texto y voz MP4'}
                  </Button>
                </>
              ) : null}
            </>
          )}
          <Button type="button" size="icon-xs" variant="ghost" onClick={onClose} disabled={busy} aria-label="Cerrar la exportación del tramo">
            <X aria-hidden />
          </Button>
        </div>
      </div>
      {desktop && mp4OptionsOpen ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border-subtle bg-surface-0 px-2 py-1.5">
          <Input
            value={mp4.title}
            maxLength={120}
            placeholder="Título sobre el MP4 (opcional)"
            onChange={(event) => mp4.setTitle(event.target.value)}
            className="h-7 min-w-40 flex-1 text-body-sm"
          />
          <Input
            value={mp4.note}
            maxLength={500}
            placeholder="Nota o comentario (opcional)"
            onChange={(event) => mp4.setNote(event.target.value)}
            className="h-7 min-w-44 flex-1 text-body-sm"
          />
          <label className="flex items-center gap-1.5 text-meta text-fg-2">
            <input
              type="checkbox"
              className="accent-[var(--primary)]"
              checked={mp4.includeVoice}
              disabled={!mp4.hasVoice}
              onChange={(event) => mp4.setIncludeVoice(event.target.checked)}
            />
            Voz de TeamSpeak
          </label>
          <label className="flex items-center gap-1.5 text-meta text-fg-2">
            <input
              type="checkbox"
              className="accent-[var(--primary)]"
              checked={mp4.includeSubtitles}
              disabled={!mp4.hasSubtitles}
              onChange={(event) => mp4.setIncludeSubtitles(event.target.checked)}
            />
            Subtítulos
          </label>
        </div>
      ) : null}
      {percent === null ? null : <Progress size="xs" value={percent} aria-label="Progreso de la exportación" />}
      <p role="status" className={failed ? 'text-meta text-destructive empty:hidden' : 'text-meta text-fg-2 empty:hidden'}>
        {line}
      </p>
    </section>
  );
}
