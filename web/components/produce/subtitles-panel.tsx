'use client';

import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { LibraryApiError } from '@/lib/api/library';
import { patchDemoVoiceLine, transcribeDemoVoice } from '@/lib/api/voice';
import {
  SUBTITLES_LABEL,
  subtitleNote,
  subtitleRows,
  toggleHiddenPhrase,
  type PhraseScope,
  type SubtitleChoice,
} from '@/lib/produce/subtitles';
import { voiceErrorText } from '@/lib/replay/voice-errors';
import { Button } from '@/components/ds/button';
import { PhraseRow, SubtitleToggle, TranscriberStatus } from './subtitle-parts';
import { useJobSubtitles, type JobSubtitlesOptions, type JobSubtitlesSource } from './use-job-subtitles';

type SubtitleOptionsProps = {
  source: JobSubtitlesSource;
  scope: PhraseScope;
  voices: boolean;
  voicesLabel: string;
  value: SubtitleChoice;
  onChange: (next: SubtitleChoice) => void;
  onVoicesChange?: (voices: boolean) => void;
  disabled?: boolean;
};

export type SubtitlesPanelProps = Omit<SubtitleOptionsProps, 'source'> & Omit<JobSubtitlesOptions, 'enabled'>;

export function SubtitlesPanel({ jobId, planAvailability, onAvailability, ...props }: SubtitlesPanelProps): ReactNode {
  const source = useJobSubtitles({
    jobId,
    voices: props.voices,
    voicesLabel: props.voicesLabel,
    enabled: props.value.enabled,
    planAvailability,
    onAvailability,
  });
  return <SubtitleOptions source={source} {...props} />;
}

export function SubtitleOptions({
  source,
  scope,
  voices,
  voicesLabel,
  value,
  onChange,
  onVoicesChange,
  disabled = false,
}: SubtitleOptionsProps): ReactNode {
  const { subs, loadError, load, matchId, availability, install, installing, installError } = source;
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<unknown>, fallback: string): Promise<void> => {
    setBusy(true);
    try {
      await work();
      await load();
    } catch (error) {
      toast.error(voiceErrorText(error instanceof LibraryApiError ? error.code : undefined, fallback));
    } finally {
      setBusy(false);
    }
  };

  const rows = subs === null ? [] : subtitleRows(subs.lines, scope, value);
  const note = subs === null || !value.enabled ? null : subtitleNote(subs);
  const locked = disabled || busy;
  const correct = (id: string, text: string, before: string): void => {
    const clean = text.trim();
    if (matchId === null || clean === '' || clean === before) return;
    void run(() => patchDemoVoiceLine({ matchId, lineId: id }, { text: clean }), 'No se pudo guardar la corrección.');
  };
  const discard = (id: string, discarded: boolean): void => {
    if (matchId === null) return;
    void run(
      () => patchDemoVoiceLine({ matchId, lineId: id }, { discarded }),
      discarded ? 'No se pudo descartar la frase.' : 'No se pudo recuperar la frase.',
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-xs leading-relaxed text-(--sp-ink-2)">
        Cada frase de las voces del equipo, con el nombre de quien habla y un color fijo por jugador; el jugador que se ve sale en blanco. Si hablan varios a la vez, se ven como mucho 2 subtítulos en vertical y 3 en horizontal. Se transcriben en este PC una vez por demo. Una corrección vale para todos los vídeos de la demo y guarda lo que oyó el transcriptor; descarta las frases que nadie dijo.
      </p>
      {onVoicesChange ? <SubtitleToggle label={voicesLabel} checked={voices} disabled={disabled} onChange={onVoicesChange} /> : null}
      <SubtitleToggle
        label={SUBTITLES_LABEL}
        checked={value.enabled && availability.enabled}
        disabled={locked || !availability.enabled}
        onChange={(enabled) => onChange({ ...value, enabled })}
      />
      {availability.reason ? (
        <p role="status" className="text-xs text-(--sp-ink-2)">
          {availability.reason}
        </p>
      ) : null}
      {value.enabled && availability.enabled ? (
        <>
          {loadError ? (
            <p role="alert" className="text-xs text-(--sp-warning)">
              {loadError}
            </p>
          ) : null}
          {subs ? (
            <>
              <TranscriberStatus
                transcriber={subs.transcriber}
                busy={locked || installing}
                installError={installError}
                onInstall={() => void install()}
              />
              {note ? (
                <p role="status" className="text-xs text-(--sp-ink-2)">
                  {note}
                </p>
              ) : null}
              {matchId !== null &&
              ['installed', 'installing'].includes(subs.transcriber.state) &&
              (subs.state === 'none' || subs.state === 'failed') ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  disabled={locked}
                  onClick={() => void run(() => transcribeDemoVoice(matchId), 'No se pudo empezar la transcripción.')}
                >
                  Transcribir ahora
                </Button>
              ) : null}
              {rows.length > 0 ? (
                <ul className="flex flex-col gap-2" aria-label="Frases de este vídeo">
                  {rows.map((row) => (
                    <PhraseRow
                      key={row.id}
                      row={row}
                      locked={locked}
                      heading={
                        <>
                          <span className="font-semibold text-(--sp-ink-1)">{row.speaker || 'Jugador'}</span> · Ronda {row.round}
                        </>
                      }
                      inputLabel={`Frase de ${row.speaker || 'un jugador'}`}
                      discardedNote="No sale en ningún vídeo de esta demo."
                      onHide={() => onChange(toggleHiddenPhrase(value, row.id))}
                      onDiscard={(discarded) => discard(row.id, discarded)}
                      onCorrect={(text) => correct(row.id, text, row.text)}
                    />
                  ))}
                </ul>
              ) : null}
              {rows.length === 0 && subs.state === 'ready' ? (
                <p className="text-xs text-(--sp-ink-2)">Nadie del equipo habla en lo que muestra este vídeo.</p>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
