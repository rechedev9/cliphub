'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Download, ExternalLink, Link2, ShieldAlert, Trophy, Users } from 'lucide-react';
import { demoUrlErrorMessage, validateDemoImportUrl } from '@/lib/api/demo-url';
import { FACEIT_CODES, FaceitServiceError, type FaceitMatchRoom as FaceitMatchRoomData, type FaceitMatchRoomTeam } from '@/lib/api/faceit';
import { FACEIT_NOT_CONFIGURED_CODE, SERVICE_UNAVAILABLE_CODE } from '@/lib/api/types';
import { demoScanError } from '@/lib/demo-parse-flow';
import { FACEIT_PLAYERS_HREF, flowHref, PRODUCE_FORMAT } from '@/lib/clips/routes';
import { formatDecimal, formatShortDate, prettyMapName } from '@/lib/format';
import { useImportDemoUrlMutation, useScanDemoMutation } from '@/lib/studio-query/use-demos';
import { useFaceitMatch } from '@/lib/studio-query/use-faceit';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { HubLayout } from '@/components/ds/hub-layout';
import { Input } from '@/components/ds/input';
import { Surface } from '@/components/ds/surface';
import { LevelBadge } from '@/components/players/level-badge';
import { PlayerAvatar } from '@/components/players/player-avatar';
import { DemoDropzone } from '@/components/upload/demo-dropzone';

const STATUS_LABELS: Readonly<Record<string, { label: string; tone: 'success' | 'brand' | 'warning' | 'danger' | 'neutral' }>> = {
  FINISHED: { label: 'Finalizada', tone: 'success' },
  ONGOING: { label: 'En curso', tone: 'brand' },
  LIVE: { label: 'En curso', tone: 'brand' },
  VOTING: { label: 'En veto', tone: 'warning' },
  READY: { label: 'Lista', tone: 'warning' },
  CANCELLED: { label: 'Cancelada', tone: 'danger' },
  ABORTED: { label: 'Abortada', tone: 'danger' },
};

function statusBadge(status: string | undefined): { label: string; tone: 'success' | 'brand' | 'warning' | 'danger' | 'neutral' } {
  const normalized = (status ?? '').toUpperCase();
  return STATUS_LABELS[normalized] ?? { label: normalized === '' ? 'Sala FACEIT' : normalized, tone: 'neutral' };
}

function fallbackRoomUrl(roomId: string): string {
  return `https://www.faceit.com/en/cs2/room/${encodeURIComponent(roomId)}`;
}

export function FaceitMatchRoom({ roomId }: { roomId: string }): ReactNode {
  const router = useRouter();
  const matchQuery = useFaceitMatch(roomId);
  const importUrlMutation = useImportDemoUrlMutation();
  const scanDemoMutation = useScanDemoMutation();

  const [manualUrl, setManualUrl] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importingUrl, setImportingUrl] = useState<string | null>(null);

  const match = matchQuery.data ?? null;
  const roomUrl = match?.room_url ?? fallbackRoomUrl(roomId);
  const statusInfo = statusBadge(match?.status);
  const mapLabel = match?.map ? prettyMapName(match.map) : 'Sala de FACEIT';

  async function handleImportUrl(targetUrl: string): Promise<void> {
    const check = validateDemoImportUrl(targetUrl);
    if (!check.ok) {
      setImportError(check.message);
      return;
    }
    setImportError(null);
    setImportingUrl(check.url);
    try {
      const result = await importUrlMutation.mutateAsync({ url: check.url });
      router.push(flowHref(PRODUCE_FORMAT.short, { job: result.id }));
    } catch (err) {
      setImportError(demoUrlErrorMessage(err));
    } finally {
      setImportingUrl(null);
    }
  }

  async function handleUrlSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    await handleImportUrl(manualUrl);
  }

  async function handleFiles(files: File[]): Promise<void> {
    const file = files[0];
    if (file === undefined || scanDemoMutation.isPending) return;
    setImportError(null);
    try {
      const scan = await scanDemoMutation.mutateAsync({ file });
      router.push(flowHref(PRODUCE_FORMAT.short, { job: scan.jobId }));
    } catch (err) {
      setImportError(demoScanError(err));
    }
  }

  const busy = importUrlMutation.isPending || scanDemoMutation.isPending;

  return (
    <HubLayout
      title={mapLabel}
      description={
        match
          ? [match.competition, match.region, match.finished_at ? formatShortDate(match.finished_at) : undefined]
              .filter((part): part is string => Boolean(part))
              .join(' · ') || `Sala ${roomId}`
          : `Sala ${roomId}`
      }
      meta={
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusInfo.tone} dot>
            {statusInfo.label}
          </Badge>
          {match?.map ? (
            <Badge tone="neutral" mono>
              {match.map}
            </Badge>
          ) : null}
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href={FACEIT_PLAYERS_HREF}>
              <ArrowLeft aria-hidden className="size-3.5" />
              Jugadores FACEIT
            </Link>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <a href={roomUrl} target="_blank" rel="noreferrer">
              <span>Abrir sala en FACEIT</span>
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </Button>
        </div>
      }
      aside={
        <Surface level="z2" radius="card" className="flex flex-col gap-4 p-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-(--sp-ink-1)">
              Importar demo y crear Short
            </h2>
            <p className="text-xs leading-relaxed text-(--sp-ink-2)">
              Descarga la demo en tu PC desde este enlace o sube el archivo .dem / .dem.zst para elegir jugador y montar un Short.
            </p>
          </div>

          {match?.demo_url ? (
            <div className="flex flex-col gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-brand-pulse)/35 bg-(--sp-brand-pulse)/10 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-(--sp-ink-1)">
                  Demo de FACEIT detectada
                </span>
                <Badge tone="brand" size="sm">
                  1 clic
                </Badge>
              </div>
              <p className="truncate font-mono text-[11px] text-(--sp-ink-2)" title={match.demo_url}>
                {match.demo_url}
              </p>
              <Button
                type="button"
                variant="primary"
                size="md"
                loading={importingUrl === match.demo_url}
                loadingText="Descargando demo…"
                disabled={busy}
                onClick={() => void handleImportUrl(match.demo_url ?? '')}
              >
                <Download aria-hidden className="size-4" />
                Importar demo por URL
              </Button>
              {match.demo_resource_urls.length > 1 ? (
                <div className="mt-1 flex flex-col gap-1 border-t border-(--sp-hairline) pt-2">
                  <span className="text-[11px] text-(--sp-ink-3)">
                    Otros mapas o partes disponibles ({match.demo_resource_urls.length - 1})
                  </span>
                  {match.demo_resource_urls.slice(1).map((url, index) => (
                    <Button
                      key={url}
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={importingUrl === url}
                      loadingText="Descargando…"
                      disabled={busy}
                      onClick={() => void handleImportUrl(url)}
                    >
                      Importar parte {index + 2}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={(event) => void handleUrlSubmit(event)} className="flex flex-col gap-2" noValidate>
            <label htmlFor="faceit-demo-url-input" className="text-xs font-medium text-(--sp-ink-2)">
              Pegar URL de la demo (.dem o .dem.zst)
            </label>
            <div className="flex gap-2">
              <Input
                id="faceit-demo-url-input"
                type="url"
                value={manualUrl}
                onChange={(event) => setManualUrl(event.target.value)}
                placeholder="https://..."
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
              />
              <Button
                type="submit"
                variant="secondary"
                size="md"
                loading={importUrlMutation.isPending && importingUrl !== match?.demo_url}
                loadingText="Importando…"
                disabled={busy || manualUrl.trim() === ''}
              >
                <Link2 aria-hidden className="size-4" />
                Importar desde URL
              </Button>
            </div>
          </form>

          <div className="space-y-2 border-t border-(--sp-hairline) pt-3">
            <p className="text-xs font-medium text-(--sp-ink-2)">
              O sube el archivo descargado
            </p>
            <DemoDropzone
              compact
              disabled={busy}
              onFiles={(files) => void handleFiles(files)}
            />
          </div>

          {importError ? (
            <p
              role="alert"
              className="rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
            >
              {importError}
            </p>
          ) : null}
        </Surface>
      }
    >
      <MatchRoomBody
        match={match}
        isLoading={matchQuery.isLoading}
        error={matchQuery.error}
        roomUrl={roomUrl}
        onRetry={() => void matchQuery.refetch()}
      />
    </HubLayout>
  );
}

function MatchRoomBody({
  match,
  isLoading,
  error,
  roomUrl,
  onRetry,
}: {
  match: FaceitMatchRoomData | null;
  isLoading: boolean;
  error: unknown;
  roomUrl: string;
  onRetry: () => void;
}): ReactNode {
  if (isLoading && match === null) {
    return (
      <div role="status" aria-label="Cargando sala de FACEIT" className="space-y-4">
        <div className="h-32 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-64 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
          <div className="h-64 animate-pulse rounded-[var(--sp-radius-card)] border border-(--sp-hairline) bg-(--sp-surface-card)" />
        </div>
      </div>
    );
  }

  if (error !== null && match === null) {
    const code = error instanceof FaceitServiceError ? error.code : '';
    let title = 'No se pudo cargar la sala de FACEIT';
    let description = 'Vuelve a intentarlo o abre la sala directamente en FACEIT para descargar la demo.';
    if (code === FACEIT_NOT_CONFIGURED_CODE) {
      title = 'FACEIT no está configurado en este PC';
      description = 'Configura FACEIT_API_KEY para ver equipos y marcador aquí, o abre la sala en FACEIT e importa la demo en el panel derecho.';
    } else if (code === SERVICE_UNAVAILABLE_CODE) {
      title = 'Servicio local de Studio inaccesible';
      description = 'Comprueba que Studio siga abierto y vuelve a intentarlo.';
    } else if (error instanceof FaceitServiceError && error.status === 404) {
      title = 'Sala de FACEIT no encontrada';
      description = 'No encontramos esta partida en FACEIT. Puedes abrir el enlace externo o subir la demo manualmente.';
    } else if (code === FACEIT_CODES.rateLimited) {
      title = 'FACEIT está limitando peticiones';
      description = 'Espera unos segundos y vuelve a intentarlo.';
    }

    return (
      <EmptyState
        icon={<ShieldAlert />}
        title={title}
        description={description}
        action={
          <Button type="button" variant="secondary" onClick={onRetry}>
            Reintentar
          </Button>
        }
        secondaryAction={
          <Button asChild variant="ghost">
            <a href={roomUrl} target="_blank" rel="noreferrer">
              Abrir sala en FACEIT
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </Button>
        }
      />
    );
  }

  if (match === null) return null;

  const teamA = match.teams[0];
  const teamB = match.teams[1];

  return (
    <div className="flex flex-col gap-4">
      <Surface level="z2" radius="card" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex items-center gap-3.5">
            <MapCover map={match.map ?? ''} className="h-14 w-24 shrink-0 rounded-[var(--sp-radius-control)]" />
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-(--sp-ink-3)">
                {match.competition || 'Partida de FACEIT'}
              </p>
              <p className="mt-0.5 text-[16px] font-semibold text-(--sp-ink-1)">
                {teamA && teamB ? `${teamA.name} vs ${teamB.name}` : prettyMapName(match.map ?? '')}
              </p>
            </div>
          </div>

          {teamA?.score !== undefined && teamB?.score !== undefined ? (
            <div className="flex items-center gap-3 rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) px-4 py-2 font-mono text-xl font-bold tabular-nums">
              <span className={cn(teamA.won ? 'text-(--sp-success)' : 'text-(--sp-ink-1)')}>
                {teamA.score}
              </span>
              <span className="text-(--sp-ink-3)">:</span>
              <span className={cn(teamB.won ? 'text-(--sp-success)' : 'text-(--sp-ink-1)')}>
                {teamB.score}
              </span>
            </div>
          ) : null}
        </div>
      </Surface>

      {match.teams.length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {match.teams.map((team) => (
            <TeamRosterCard key={team.key} team={team} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Users />}
          title="Sin plantilla disponible"
          description="FACEIT todavía no ha devuelto los jugadores de esta sala."
        />
      )}
    </div>
  );
}

function TeamRosterCard({ team }: { team: FaceitMatchRoomTeam }): ReactNode {
  const hasStats = team.players.some((player) => player.kills !== undefined || player.deaths !== undefined);

  return (
    <Surface level="z2" radius="card" className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-(--sp-hairline) px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {team.won ? <Trophy aria-hidden className="size-4 shrink-0 text-(--sp-success)" /> : null}
          <h3 className="truncate text-[14px] font-semibold text-(--sp-ink-1)">{team.name}</h3>
        </div>
        {team.score !== undefined ? (
          <Badge tone={team.won ? 'success' : 'neutral'} mono>
            {team.score}
          </Badge>
        ) : null}
      </div>

      <ul className="divide-y divide-(--sp-hairline)">
        {team.players.map((player) => (
          <li key={player.player_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <PlayerAvatar nickname={player.nickname} playerID={player.player_id} avatar={player.avatar} size={32} />
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-(--sp-ink-1)">{player.nickname}</p>
                {player.steam_id64 ? (
                  <p className="truncate font-mono text-[11px] text-(--sp-ink-3)">{player.steam_id64}</p>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              {hasStats ? (
                <div className="text-right font-mono text-xs tabular-nums">
                  <p className="text-(--sp-ink-1)">
                    {player.kills ?? 0} / {player.deaths ?? 0} / {player.assists ?? 0}
                  </p>
                  <p className="text-[11px] text-(--sp-ink-3)">
                    {player.kd !== undefined ? `${formatDecimal(player.kd, 2)} K/D` : ''}
                    {player.adr !== undefined && player.adr > 0 ? ` · ${Math.round(player.adr)} ADR` : ''}
                  </p>
                </div>
              ) : null}
              <LevelBadge level={player.skill_level} className="size-6 text-[11px]" />
            </div>
          </li>
        ))}
      </ul>
    </Surface>
  );
}
