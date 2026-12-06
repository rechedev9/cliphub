'use client';

import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mic, Trash2 } from 'lucide-react';
import { listLibraryMatches, LibraryApiError, type LibraryMatch } from '@/lib/api/library';
import { type VoicePluginStatus, type VoiceRecording } from '@/lib/api/voice-plugin';
import { getDesktopSettingsBridge, teamSpeakInstallError } from '@/lib/desktop-settings';
import { VOICE_SETTINGS_ANCHOR } from '@/lib/nav-groups';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import {
  useAttachVoiceRecordingMutation,
  useDeleteVoiceRecordingMutation,
  useInstallTeamSpeakPluginMutation,
  useSetupVoicePluginMutation,
  useVoicePlugin,
  useVoiceRecordings,
} from '@/lib/studio-query/use-settings';
import { matchLabel, recordingMatchChoices, recordingTitle } from '@/lib/voice-plugin-view';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { Select } from '@/components/ds/select';
import { Surface } from '@/components/ds/surface';
import { SettingsSection } from './settings-section';

type Notice = { tone: 'ok' | 'error'; text: string } | null;

export function TeamSpeakSettings(): ReactNode {
  const queryClient = useQueryClient();
  const pluginQuery = useVoicePlugin();
  const recordingsQuery = useVoiceRecordings();
  const matchesQuery = useQuery<LibraryMatch[]>({
    queryKey: ['settings', 'voice-library-matches'],
    queryFn: () => listLibraryMatches().catch(() => []),
    staleTime: 60_000,
  });
  const setupMutation = useSetupVoicePluginMutation();
  const installPluginMutation = useInstallTeamSpeakPluginMutation();

  const [notice, setNotice] = useState<Notice>(null);
  const [installing, setInstalling] = useState(false);

  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.voicePlugin }),
      queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.voiceRecordings }),
    ]);
  };

  const install = async (): Promise<void> => {
    setInstalling(true);
    setNotice(null);
    try {
      const status = await setupMutation.mutateAsync().catch((error: unknown) => {
        if (error instanceof LibraryApiError && error.code === 'cs2_not_found') return null;
        throw error;
      });
      const bridge = getDesktopSettingsBridge();
      if (bridge?.installTeamSpeakPlugin === undefined) {
        setNotice({ tone: 'error', text: 'El plugin se instala desde la app de escritorio de Studio.' });
        return;
      }
      const failure = teamSpeakInstallError(await installPluginMutation.mutateAsync());
      if (failure !== null) {
        setNotice({ tone: 'error', text: failure });
        return;
      }
      setNotice({
        tone: 'ok',
        text:
          status === null
            ? 'TeamSpeak te pedirá confirmar la instalación. No encontramos CS2: graba con el atajo del plugin.'
            : 'TeamSpeak te pedirá confirmar la instalación. Reinicia CS2 para que grabe solo en tus partidas.',
      });
    } catch {
      setNotice({ tone: 'error', text: 'No se pudo preparar la instalación. Inténtalo de nuevo.' });
    } finally {
      setInstalling(false);
      void refresh();
    }
  };

  const loading = pluginQuery.isLoading || recordingsQuery.isLoading;
  const offline = pluginQuery.isError || recordingsQuery.isError;
  const status = pluginQuery.data;
  const recordings = recordingsQuery.data?.recordings ?? [];
  const matches = matchesQuery.data ?? [];

  let body: ReactNode;
  if (loading && status === undefined) {
    body = (
      <div
        role="status"
        aria-label="Leyendo el plugin de TeamSpeak"
        className="h-24 w-full animate-pulse rounded-[var(--sp-radius-card)] bg-(--sp-surface-elevated)"
      />
    );
  } else if (offline || status === undefined) {
    body = (
      <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
        Studio no responde ahora. Vuelve a abrir Ajustes en un momento.
      </Surface>
    );
  } else {
    const pending = recordings.filter((recording) => recording.status === 'pending');
    const attachedWithFailures = recordings.filter(
      (recording) => recording.status === 'attached' && recording.tracks.some((track) => track.failed),
    );
    body = (
      <>
        <PluginStatusLines status={status} />
        {pending.length > 0 ? (
          <div className="flex flex-col gap-3">
            <h3 className="text-[14px] font-semibold text-(--sp-ink-1)">Grabaciones sin partida</h3>
            {pending.map((recording) => (
              <PendingRecording key={recording.id} recording={recording} matches={matches} />
            ))}
          </div>
        ) : null}
        {attachedWithFailures.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-[14px] font-semibold text-(--sp-ink-1)">Pistas que no se pudieron leer</h3>
            {attachedWithFailures.map((recording) => (
              <Surface key={recording.id} level="z1" radius="card" className="flex flex-col gap-1 px-4 py-3">
                <p className="text-[13px] font-medium text-(--sp-ink-1)">{recordingTitle(recording)}</p>
                <FailedTracks recording={recording} />
              </Surface>
            ))}
          </div>
        ) : null}
      </>
    );
  }

  return (
    <SettingsSection
      id={VOICE_SETTINGS_ANCHOR}
      title="TeamSpeak y voz del equipo"
      description="Un plugin de TeamSpeak 3 graba una pista por persona mientras juegas una partida de CS2, y Studio la coloca sola en su demo. Solo graba con la grabación activada en TeamSpeak, y el audio no sale de este PC."
      status={status?.game_state === 'installed' ? <Badge tone="success" dot>Listo</Badge> : null}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="primary" onClick={() => void install()} loading={installing} loadingText="Preparando…">
          <Mic aria-hidden className="size-4" />
          Instalar plugin de TeamSpeak
        </Button>
      </div>
      {notice ? (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={notice.tone === 'error' ? 'text-xs text-(--sp-danger)' : 'text-xs text-(--sp-success)'}
        >
          {notice.text}
        </p>
      ) : null}
      {body}
    </SettingsSection>
  );
}

function PluginStatusLines({ status }: { status: VoicePluginStatus }): ReactNode {
  let cs2: string;
  if (!status.cs2_found) cs2 = 'No encontramos CS2 en este PC: el plugin solo graba con su atajo.';
  else if (status.game_state === 'installed') cs2 = 'CS2 avisa a Studio cuando empieza una partida.';
  else if (status.game_state === 'stale') cs2 = 'La configuración de CS2 es de otro arranque: vuelve a pulsar Instalar.';
  else cs2 = 'Falta la configuración de CS2: pulsa Instalar.';

  const live = status.live.live
    ? `Partida en curso${status.live.map ? ` en ${status.live.map}` : ''}: el plugin graba si la grabación está activada.`
    : null;

  return (
    <Surface level="z1" radius="card" className="px-4 py-3">
      <ul className="flex flex-col gap-1.5 text-[13px] text-(--sp-ink-2)">
        <li>{cs2}</li>
        {live ? <li className="font-medium text-(--sp-ink-1)">{live}</li> : null}
        <li className="break-all font-mono text-xs text-(--sp-ink-3)">Grabaciones en {status.inbox}</li>
      </ul>
    </Surface>
  );
}

function FailedTracks({ recording }: { recording: VoiceRecording }): ReactNode {
  const failed = recording.tracks.filter((track) => track.failed);
  if (failed.length === 0) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-xs text-(--sp-danger)">
      {failed.map((track) => (
        <li key={track.file}>{`${track.nickname || track.file}: ${track.failed}`}</li>
      ))}
    </ul>
  );
}

function PendingRecording({ recording, matches }: { recording: VoiceRecording; matches: LibraryMatch[] }): ReactNode {
  const choices = recordingMatchChoices(recording, matches);
  const [matchId, setMatchId] = useState(choices[0]?.id ?? '');
  const effectiveMatchId = choices.some((m) => m.id === matchId) ? matchId : (choices[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const attachMutation = useAttachVoiceRecordingMutation();
  const deleteMutation = useDeleteVoiceRecordingMutation();
  const busy = attachMutation.isPending || deleteMutation.isPending;

  const attach = async (): Promise<void> => {
    if (effectiveMatchId === '') return;
    setError(null);
    try {
      await attachMutation.mutateAsync({ id: recording.id, matchId: effectiveMatchId });
    } catch (cause) {
      setError(cause instanceof LibraryApiError && cause.code === 'voice_present' ? 'Esa partida ya tiene voz del equipo.' : 'No se pudo asociar la grabación.');
    }
  };

  const remove = async (): Promise<void> => {
    setError(null);
    try {
      await deleteMutation.mutateAsync(recording.id);
    } catch {
      setError('No se pudo borrar la grabación.');
    }
  };

  return (
    <Surface level="z1" radius="card" className="flex flex-col gap-2.5 px-4 py-3">
      <p className="text-[13px] font-medium text-(--sp-ink-1)">{recordingTitle(recording)}</p>
      {recording.note ? <p className="text-xs text-(--sp-ink-2)">{recording.note}</p> : null}
      <p className="text-xs text-(--sp-ink-3)">{recording.tracks.map((track) => track.nickname).join(', ')}</p>
      <FailedTracks recording={recording} />
      <div className="flex flex-wrap items-center gap-2">
        {choices.length > 0 ? (
          <>
            <div className="min-w-0 flex-1">
              <Select
                aria-label="Partida de la grabación"
                value={effectiveMatchId}
                onChange={(event) => setMatchId(event.target.value)}
              >
                {choices.map((match) => (
                  <option key={match.id} value={match.id}>
                    {matchLabel(match)}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="button" variant="secondary" size="sm" disabled={busy || effectiveMatchId === ''} onClick={() => void attach()}>
              Asociar
            </Button>
          </>
        ) : (
          <p className="text-xs text-(--sp-ink-2)">Importa la demo de esta partida y Studio la asociará sola.</p>
        )}
        <ConfirmDialog
          title="Borrar grabación de este PC"
          description="Se eliminará permanentemente esta grabación de TeamSpeak. No se puede deshacer."
          confirmLabel="Borrar de este PC"
          pendingLabel="Borrando…"
          tone="destructive"
          onConfirm={remove}
          trigger={
            <Button type="button" variant="ghost" size="sm" disabled={busy} className="hover:bg-(--sp-danger)/12 hover:text-(--sp-danger)">
              <Trash2 aria-hidden className="size-3.5" />
              Borrar
            </Button>
          }
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          {error}
        </p>
      ) : null}
    </Surface>
  );
}
