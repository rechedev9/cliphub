'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { BarChart2, ChevronDown, ExternalLink, RefreshCw, Unlink } from 'lucide-react';
import { PublicationApiError } from '@/lib/api/publications';
import {
  useConnectYouTubeMutation,
  useDisconnectYouTubeMutation,
  useYouTubeStatus,
} from '@/lib/studio-query/use-publications';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { cn } from '@/lib/utils';
import { SettingsSection } from './settings-section';

const GOOGLE_OAUTH_GUIDE_URL = 'https://console.cloud.google.com/apis/credentials';

export function YouTubeAccount(): ReactNode {
  const statusQuery = useYouTubeStatus();
  const connectMutation = useConnectYouTubeMutation();
  const disconnectMutation = useDisconnectYouTubeMutation();

  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [waitingBrowser, setWaitingBrowser] = useState(false);

  const status = statusQuery.data;
  const connected = status?.connected === true;
  const connecting = status?.connecting === true;
  const needsClientId = status !== undefined && !status.clientIdConfigured;

  let badge: ReactNode;
  if (statusQuery.isLoading && status === undefined) {
    badge = <Badge tone="neutral">Comprobando…</Badge>;
  } else if (statusQuery.isError && status === undefined) {
    badge = <Badge tone="warning">Sin datos</Badge>;
  } else if (connected) {
    badge = (
      <Badge tone="success" dot>
        Conectado
      </Badge>
    );
  } else if (connecting) {
    badge = (
      <Badge tone="brand" dot pulse>
        Esperando permiso…
      </Badge>
    );
  } else {
    badge = <Badge tone="neutral">Sin conectar</Badge>;
  }

  async function onConnect(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    setError(undefined);
    try {
      const result = await connectMutation.mutateAsync(
        clientId.trim() !== '' || clientSecret.trim() !== ''
          ? { clientId: clientId.trim(), clientSecret: clientSecret.trim() }
          : undefined,
      );
      setWaitingBrowser(true);
      window.open(result.authUrl, '_blank', 'noopener,noreferrer');
      await statusQuery.refetch();
    } catch (err) {
      setWaitingBrowser(false);
      if (err instanceof PublicationApiError && err.code === 'youtube_oauth_not_configured') {
        setError(
          'Falta un Client ID de Google OAuth. Introduce tu Client ID abajo o define ZV_YOUTUBE_CLIENT_ID antes de conectar.',
        );
        return;
      }
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la conexión con YouTube.');
    }
  }

  async function onDisconnect(): Promise<void> {
    setError(undefined);
    setWaitingBrowser(false);
    try {
      await disconnectMutation.mutateAsync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo desconectar la cuenta de YouTube.');
    }
  }

  const shownError = error ?? (!connected ? status?.lastError : undefined);

  return (
    <SettingsSection
      id="youtube"
      title="YouTube (solo lectura)"
      description="Conecta tu canal para actualizar vistas, me gusta, comentarios y retención de los vídeos que marques como publicados. Studio nunca sube vídeos ni modifica tu canal."
      status={badge}
    >
      {connected && status ? (
        <Surface level="z1" radius="card" className="flex flex-col gap-3 px-4 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-[14px] font-semibold text-(--sp-ink-1)">
                {status.channelTitle || 'Canal de YouTube conectado'}
              </span>
              {status.channelId ? (
                <span className="font-mono text-xs text-(--sp-ink-3)">{status.channelId}</span>
              ) : null}
            </div>
            <Badge tone="neutral">Solo lectura</Badge>
          </div>
          <p className="text-xs text-(--sp-ink-2)">
            Permisos activos: YouTube Data API (lectura) y YouTube Analytics (retención). Token cifrado en este PC con Windows DPAPI.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={statusQuery.isFetching}
              onClick={() => void statusQuery.refetch()}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Comprobar estado
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={disconnectMutation.isPending}
              loadingText="Desconectando…"
              onClick={() => void onDisconnect()}
            >
              <Unlink aria-hidden className="size-3.5" />
              Desconectar
            </Button>
          </div>
        </Surface>
      ) : (
        <form onSubmit={(event) => void onConnect(event)} className="flex flex-col gap-4">
          <Surface level="z1" radius="card" className="flex flex-col gap-2 px-4 py-3">
            <div className="flex items-center gap-2 text-[13px] font-medium text-(--sp-ink-1)">
              <BarChart2 aria-hidden className="size-4 text-(--sp-ink-2)" />
              <span>Alcance estrictamente de solo lectura</span>
            </div>
            <p className="text-xs leading-relaxed text-(--sp-ink-2)">
              Solo se solicitan los ámbitos <span className="font-mono text-(--sp-ink-1)">youtube.readonly</span> y{' '}
              <span className="font-mono text-(--sp-ink-1)">yt-analytics.readonly</span>. Tus credenciales se guardan cifradas localmente con Windows DPAPI.
            </p>
          </Surface>

          {needsClientId ? (
            <Surface level="z1" radius="card" className="flex flex-col gap-3 px-4 py-3.5">
              <p className="text-[13px] font-medium text-(--sp-ink-1)">1. Crea un cliente de escritorio en Google Cloud</p>
              <details>
              <summary className="cursor-pointer text-[13px] text-(--sp-ink-2)">Instrucciones y configuración avanzada</summary>
              <p className="text-xs leading-relaxed text-(--sp-ink-2)">
                Para conectar tu cuenta sin servidor intermedio, crea un ID de cliente OAuth de tipo «Aplicación de escritorio» en{' '}
                <a
                  href={GOOGLE_OAUTH_GUIDE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    'inline-flex items-center gap-1 text-(--sp-ink-1) underline decoration-(--sp-hairline-strong) underline-offset-4 hover:decoration-white',
                    DS_FOCUS_RING,
                  )}
                >
                  Google Cloud Console <ExternalLink className="size-3" aria-hidden />
                </a>{' '}
                (con YouTube Data API v3 y YouTube Analytics API activadas), o define la variable{' '}
                <span className="font-mono text-(--sp-ink-1)">ZV_YOUTUBE_CLIENT_ID</span>.
              </p>
              </details>
              <div className="flex flex-col gap-2">
                <label htmlFor="yt-client-id" className="text-xs font-medium text-(--sp-ink-2)">
                  2. Pega el Client ID de Google OAuth
                </label>
                <Input
                  id="yt-client-id"
                  value={clientId}
                  onChange={(event) => setClientId(event.currentTarget.value)}
                  placeholder="1234567890-abc.apps.googleusercontent.com"
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono text-xs"
                />
              </div>
              <div className="flex flex-col gap-2">
                <label htmlFor="yt-client-secret" className="text-xs font-medium text-(--sp-ink-2)">
                  Client Secret (solo si Google lo exige)
                </label>
                <Input
                  id="yt-client-secret"
                  type="password"
                  value={clientSecret}
                  onChange={(event) => setClientSecret(event.currentTarget.value)}
                  placeholder="Opcional"
                  autoComplete="off"
                />
              </div>
            </Surface>
          ) : (
            <details className="group border-t border-(--sp-hairline) pt-3 text-xs text-(--sp-ink-2)">
              <summary className="flex cursor-pointer list-none items-center justify-between py-1 font-medium text-(--sp-ink-1)">
                <span>
                  Credenciales OAuth ({status?.clientIdSource === 'env' ? 'ZV_YOUTUBE_CLIENT_ID' : 'guardadas'})
                </span>
                <ChevronDown className="size-3.5 text-(--sp-ink-3) transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                {status?.clientId ? (
                  <p className="font-mono text-xs text-(--sp-ink-3)">Client ID activo: {status.clientId}</p>
                ) : null}
                <Input
                  value={clientId}
                  onChange={(event) => setClientId(event.currentTarget.value)}
                  placeholder="Cambiar Client ID (opcional)"
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono text-xs"
                />
                <Input
                  type="password"
                  value={clientSecret}
                  onChange={(event) => setClientSecret(event.currentTarget.value)}
                  placeholder="Client Secret (opcional)"
                  autoComplete="off"
                />
              </div>
            </details>
          )}

          {waitingBrowser || connecting ? (
            <p role="status" className="text-xs text-(--sp-ink-2)">
              Completa el permiso en la pestaña del navegador que se abrió. Esta pantalla se actualizará sola en cuanto autorices el acceso.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={connectMutation.isPending}
              loadingText="Abriendo navegador…"
              disabled={needsClientId && clientId.trim() === ''}
            >
              {needsClientId ? '3. Autorizar en YouTube' : 'Conectar con YouTube'}
            </Button>
          </div>
        </form>
      )}

      {shownError ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          {shownError}
        </p>
      ) : null}
    </SettingsSection>
  );
}
