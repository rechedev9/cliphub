'use client';

import type { ReactNode } from 'react';
import type { VoiceTranscriber } from '@/lib/api/voice';
import type { VocabMark } from '@/lib/produce/vocab-marks';
import { voiceErrorText } from '@/lib/replay/voice-errors';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { Switch } from '@/components/ds/switch';

const PARAKEET_CREDIT =
  'Funciona sin conexión en este PC. Usa el modelo NVIDIA Parakeet TDT 0.6B v3, de NVIDIA, con licencia CC BY 4.0.';

export function SubtitleToggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}): ReactNode {
  return (
    <div
      className={cn(
        'flex min-h-9 items-center justify-between gap-3 text-[13px] text-(--sp-ink-1)',
        disabled && 'opacity-55',
      )}
    >
      <span>{label}</span>
      <Switch checked={checked} disabled={disabled} aria-label={label} onCheckedChange={onChange} />
    </div>
  );
}

function megabytes(bytes: number): number {
  return Math.max(1, Math.round(bytes / (1 << 20)));
}

export type TranscriberStatusProps = {
  transcriber: VoiceTranscriber;
  busy: boolean;
  onInstall: () => void;
  installError: string | null;
};

export function TranscriberStatus({ transcriber, busy, onInstall, installError }: TranscriberStatusProps): ReactNode {
  if (transcriber.state === 'unsupported') {
    return (
      <p className="text-xs text-(--sp-warning)">La transcripción solo funciona en Windows de 64 bits.</p>
    );
  }
  const done =
    transcriber.download_bytes > 0
      ? Math.round(((transcriber.done_bytes ?? 0) / transcriber.download_bytes) * 100)
      : 0;
  const size = transcriber.download_bytes > 0 ? ` (unos ${megabytes(transcriber.download_bytes)} MB)` : '';

  return (
    <div className="flex flex-col gap-1.5">
      {transcriber.state === 'not_installed' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-(--sp-ink-2)">
            Para transcribir, Studio descarga el transcriptor una sola vez{size}.
          </span>
          <Button type="button" variant="secondary" size="sm" loading={busy} loadingText="Empezando la descarga…" onClick={onInstall}>
            Descargar el transcriptor
          </Button>
        </div>
      ) : null}
      {transcriber.state === 'installing' ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          Descargando el transcriptor… {done} % de unos {megabytes(transcriber.download_bytes)} MB
        </p>
      ) : null}
      {transcriber.state === 'failed' ? (
        <div className="flex flex-wrap items-center gap-2">
          <span role="alert" className="text-xs text-(--sp-warning)">
            {voiceErrorText(transcriber.error_code, 'No se pudo descargar el transcriptor.')}
          </span>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onInstall}>
            Reintentar
          </Button>
        </div>
      ) : null}
      {installError !== null && transcriber.state !== 'failed' ? (
        <p role="alert" className="text-xs text-(--sp-warning)">
          {installError}
        </p>
      ) : null}
      <p className="text-xs text-(--sp-ink-3)">{PARAKEET_CREDIT}</p>
    </div>
  );
}

export type PhraseRowData = {
  id: string;
  text: string;
  corrected: boolean;
  original: string | null;
  discarded: boolean;
  hidden: boolean;
  vocab?: VocabMark | null;
};

function VocabNote({ mark, locked, onUndo }: { mark: VocabMark; locked: boolean; onUndo: () => void }): ReactNode {
  const changed = mark.parts.filter((part) => part.heard !== null).length;
  return (
    <div className="flex flex-col gap-1 text-xs text-(--sp-ink-2)">
      <p>
        {changed === 1 ? 'Studio cambió la palabra marcada: ' : 'Studio cambió las palabras marcadas: '}
        {mark.parts.map((part, index) =>
          part.heard === null ? (
            <span key={index}>{part.text}</span>
          ) : (
            <mark
              key={index}
              title={`Se oyó «${part.heard}»`}
              className="rounded-[4px] bg-(--sp-brand-pulse)/20 px-1 font-semibold text-(--sp-ink-1)"
            >
              {part.text}
            </mark>
          ),
        )}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 text-(--sp-ink-3)">
        <span>El transcriptor oyó: «{mark.heard}»</span>
        <Button type="button" variant="ghost" size="sm" disabled={locked} onClick={onUndo}>
          Deshacer el cambio
        </Button>
      </div>
    </div>
  );
}

export type PhraseRowProps = {
  row: PhraseRowData;
  heading: ReactNode;
  inputLabel: string;
  discardedNote: string;
  locked: boolean;
  onHide: (hidden: boolean) => void;
  onDiscard: (discarded: boolean) => void;
  onCorrect: (text: string) => void;
};

export function PhraseRow({
  row,
  heading,
  inputLabel,
  discardedNote,
  locked,
  onHide,
  onDiscard,
  onCorrect,
}: PhraseRowProps): ReactNode {
  return (
    <Surface
      level="z3"
      radius="card"
      asChild
      className={cn('flex flex-col gap-1.5 p-2.5', (row.hidden || row.discarded) && 'opacity-60')}
    >
      <li>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-(--sp-ink-2)">
          <span>
            {heading}
            {row.corrected ? ' · corregida' : ''}
            {row.discarded ? ' · descartada' : ''}
          </span>
          <span className="flex flex-wrap items-center gap-1">
            {row.discarded ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                aria-pressed={row.hidden}
                onClick={() => onHide(!row.hidden)}
              >
                {row.hidden ? 'Mostrar en este vídeo' : 'Ocultar en este vídeo'}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={locked}
              aria-pressed={row.discarded}
              onClick={() => onDiscard(!row.discarded)}
            >
              {row.discarded ? 'Recuperar la frase' : 'Descartar en todos los vídeos'}
            </Button>
          </span>
        </div>
        <Input
          key={`${row.id}:${row.text}`}
          defaultValue={row.text}
          disabled={locked || row.hidden || row.discarded}
          maxLength={2000}
          aria-label={inputLabel}
          onBlur={(event) => onCorrect(event.target.value)}
        />
        {row.vocab && !row.discarded ? (
          <VocabNote mark={row.vocab} locked={locked || row.hidden} onUndo={() => onCorrect(row.vocab?.heard ?? row.text)} />
        ) : null}
        {row.original === null ? null : (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-(--sp-ink-3)">
            <span>El transcriptor oyó: «{row.original}»</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={locked || row.discarded}
              onClick={() => onCorrect(row.original ?? '')}
            >
              Volver al original
            </Button>
          </div>
        )}
        {row.discarded ? <p className="text-xs text-(--sp-ink-3)">{discardedNote}</p> : null}
      </li>
    </Surface>
  );
}
