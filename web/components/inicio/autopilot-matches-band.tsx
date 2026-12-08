'use client';

import Link from 'next/link';
import { useId, useState, type FormEvent, type ReactElement, type ReactNode } from 'react';
import { ArrowRight, Check, ExternalLink, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  importAutopilotMatch,
  type AutopilotImportResult,
  type AutopilotMatch,
  type AutopilotProposedMoment,
} from '@/lib/api/autopilot';
import { PLAN_READY_STATUSES } from '@/lib/api/types';
import { flowHref, SHORTS_HREF } from '@/lib/clips/routes';
import { currentEdition } from '@/lib/edition-routes';
import { prettyMapName, timeAgo } from '@/lib/format';
import { BRAND_NAME } from '@/lib/product-name';
import {
  useAutopilotMatches,
  useAutopilotProposedShorts,
  useDismissAutopilotMatchMutation,
  useImportAutopilotMatchMutation,
  useScanAutopilotMutation,
} from '@/lib/studio-query/use-autopilot';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ds/dialog';
import { Input } from '@/components/ds/input';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';

type FaceitMissingState = {
  readonly matchId: string;
  readonly roomUrl?: string;
  readonly message: string;
};

const IN_FLIGHT_JOB_STATUSES: ReadonlySet<string> = new Set(['queued', 'scanning', 'parsing']);

function hasKnownMap(map: string | undefined): map is string {
  return map !== undefined && map.trim() !== '' && map !== 'Unknown';
}

function parseTimestampMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function formatProposedPlay(moment: AutopilotProposedMoment): string {
  const parts = [`Ronda ${moment.round}`];
  if (moment.kills > 0) {
    parts.push(moment.kills === 1 ? '1 baja' : `${moment.kills} bajas`);
  }
  const scorePct = Math.round((moment.personalScore ?? moment.score) * 100);
  parts.push(`${scorePct} %`);
  return parts.join(' · ');
}

function AutopilotProposedList({
  jobId,
  fallbackMoments,
}: {
  readonly jobId: string;
  readonly fallbackMoments: readonly AutopilotProposedMoment[];
}): ReactElement {
  const batchQuery = useAutopilotProposedShorts(jobId, true);
  const plays = batchQuery.data && batchQuery.data.moments.length > 0 ? batchQuery.data.moments : fallbackMoments;

  if (batchQuery.isLoading && plays.length === 0) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-(--sp-ink-2)">
        <Loader2 aria-hidden className="size-3.5 animate-spin" />
        Buscando jugadas para Auto-Shorts…
      </p>
    );
  }
  if (plays.length === 0) {
    return (
      <p className="text-xs text-(--sp-ink-2)">
        Partida analizada. Abre el editor de Shorts para elegir jugadas manualmente.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5 rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-canvas)/60 px-3 py-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-(--sp-ink-1)">
        <Sparkles aria-hidden className="size-3.5 text-(--sp-brand-pulse)" />
        <span>
          {plays.length === 1
            ? '1 Short propuesto (Auto-Shorts)'
            : `${plays.length} Shorts propuestos (Auto-Shorts)`}
        </span>
      </div>
      <ul className="flex flex-col gap-1 text-xs text-(--sp-ink-2)">
        {plays.slice(0, 4).map((moment) => (
          <li key={moment.segmentId} className="truncate font-mono tabular-nums">
            {formatProposedPlay(moment)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AutopilotMatchCard({
  match,
  importing,
  dismissing,
  faceitMissing,
  errorMessage,
  onImport,
  onDismiss,
}: {
  readonly match: AutopilotMatch;
  readonly importing: boolean;
  readonly dismissing: boolean;
  readonly faceitMissing: FaceitMissingState | null;
  readonly errorMessage: string | null;
  readonly onImport: (match: AutopilotMatch) => void;
  readonly onDismiss: (id: string) => void;
}): ReactElement {
  const mapLabel = hasKnownMap(match.map) ? prettyMapName(match.map) : 'Partida CS2';
  const playedMs = parseTimestampMs(match.playedAt);
  const subtitleParts = [
    match.playerName?.trim() ?? '',
    playedMs > 0 ? timeAgo(playedMs) : '',
  ].filter(Boolean);
  const jobStatus = match.jobStatus ?? '';
  const jobReady = match.status === 'imported' && match.jobId !== undefined && PLAN_READY_STATUSES.has(jobStatus);
  const jobInFlight = match.status === 'imported' && IN_FLIGHT_JOB_STATUSES.has(jobStatus);
  const jobNeedsPlayer = match.status === 'imported' && match.jobId !== undefined && jobStatus === 'scanned';

  return (
    <Surface level="z2" className="flex flex-col justify-between gap-3 p-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{match.source === 'faceit' ? 'FACEIT' : 'Steam'}</Badge>
              <h3 className="truncate text-[14px] font-semibold text-(--sp-ink-1)">{mapLabel}</h3>
            </div>
            {subtitleParts.length > 0 ? (
              <p className="truncate text-xs text-(--sp-ink-2)">{subtitleParts.join(' · ')}</p>
            ) : null}
          </div>

          {match.status === 'new' ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Descartar partida"
              disabled={dismissing || importing}
              onClick={() => onDismiss(match.id)}
            >
              <X aria-hidden className="size-3.5" />
            </Button>
          ) : null}
        </div>

        {jobInFlight ? (
          <div className="flex items-center gap-2 text-xs text-(--sp-ink-2)">
            <Loader2 aria-hidden className="size-3.5 animate-spin text-(--sp-brand-pulse)" />
            <span>Analizando demo para proponer jugadas…</span>
          </div>
        ) : null}

        {jobNeedsPlayer && match.jobId ? (
          <p className="text-xs text-(--sp-ink-2)">
            Demo descargada. Elige el jugador en el editor de Shorts para analizar sus jugadas.
          </p>
        ) : null}

        {jobReady && match.jobId ? (
          <AutopilotProposedList jobId={match.jobId} fallbackMoments={match.proposedMoments} />
        ) : null}

        {match.status === 'imported' && jobStatus === 'failed' ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            {match.jobFailureReason || 'No se pudo analizar la demo importada.'}
          </p>
        ) : null}

        {faceitMissing !== null ? (
          <div className="flex flex-col gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-warning)/40 bg-(--sp-warning)/10 px-3 py-2 text-xs text-(--sp-ink-1)">
            <p>{faceitMissing.message}</p>
            <div className="flex flex-wrap items-center gap-2">
              {faceitMissing.roomUrl ? (
                <Button asChild variant="secondary" size="sm">
                  <a href={faceitMissing.roomUrl} target="_blank" rel="noreferrer">
                    Abrir sala FACEIT
                    <ExternalLink aria-hidden className="size-3.5" />
                  </a>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={importing}
                loadingText="Buscando…"
                onClick={() => onImport(match)}
              >
                Reintentar desde Descargas
              </Button>
            </div>
          </div>
        ) : null}

        {errorMessage !== null ? (
          <p role="alert" className="text-xs text-(--sp-danger)">
            {errorMessage}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {match.status === 'new' ? (
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={importing}
              loadingText="Importando…"
              disabled={dismissing}
              onClick={() => onImport(match)}
            >
              Importar
              <ArrowRight aria-hidden className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={importing || dismissing}
              onClick={() => onDismiss(match.id)}
            >
              Descartar
            </Button>
          </>
        ) : null}

        {jobNeedsPlayer && match.jobId ? (
          <Button asChild variant="primary" size="sm">
            <Link href={flowHref('short', { job: match.jobId })}>
              Elegir jugador
              <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          </Button>
        ) : null}

        {jobReady && match.jobId ? (
          <>
            <Button asChild variant="primary" size="sm">
              <Link href={`${SHORTS_HREF}/${encodeURIComponent(match.jobId)}`}>
                Generar Short
                <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={dismissing}
              onClick={() => onDismiss(match.id)}
            >
              <Check aria-hidden className="size-3.5" />
              Ocultar
            </Button>
          </>
        ) : null}
      </div>
    </Surface>
  );
}

function AutopilotSteamDialog({
  match,
  onOpenChange,
  onImported,
}: {
  readonly match: AutopilotMatch | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onImported: () => void;
}): ReactElement {
  const userId = useId();
  const passId = useId();
  const guardId = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!match) return;
    const form = new FormData(event.currentTarget);
    const username = String(form.get('username') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const guard = String(form.get('guard') ?? '').trim();
    if (username === '' || password === '' || guard === '') {
      setError('Hacen falta usuario, contraseña y Steam Guard.');
      return;
    }
    setPending(true);
    setError(null);
    const outcome: AutopilotImportResult = await importAutopilotMatch(match.id, {
      credentials: { username, password, guard },
    });
    setPending(false);
    if (outcome.kind === 'imported') {
      onOpenChange(false);
      onImported();
      return;
    }
    if (outcome.kind === 'needCredentials') {
      setError('Steam no aceptó esa sesión. Revisa usuario, contraseña y Steam Guard.');
      return;
    }
    if (outcome.kind === 'offline') {
      setError(`El servicio local de ${BRAND_NAME} no está en marcha.`);
      return;
    }
    setError(outcome.message);
  }

  return (
    <Dialog open={match !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Descargar partida de Steam</DialogTitle>
          <DialogDescription>
            Valve pide una sesión corta de Steam para entregar la demo. Tus credenciales no se guardan en disco.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void onSubmit(event)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={userId} className="text-[13px] font-medium text-(--sp-ink-1)">
              Usuario de Steam
            </label>
            <Input id={userId} name="username" autoComplete="off" spellCheck={false} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={passId} className="text-[13px] font-medium text-(--sp-ink-1)">
              Contraseña
            </label>
            <Input id={passId} name="password" type="password" autoComplete="off" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={guardId} className="text-[13px] font-medium text-(--sp-ink-1)">
              Steam Guard
            </label>
            <Input id={guardId} name="guard" autoComplete="one-time-code" spellCheck={false} />
          </div>
          {error !== null ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" variant="primary" loading={pending} loadingText="Descargando…">
              Importar demo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AutopilotMatchesBand(): ReactNode {
  const desktop = currentEdition() === 'desktop';
  const matchesQuery = useAutopilotMatches({ enabled: desktop });
  const scanMutation = useScanAutopilotMutation();
  const dismissMutation = useDismissAutopilotMatchMutation();
  const importMutation = useImportAutopilotMatchMutation();

  const [importingId, setImportingId] = useState<string | null>(null);
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [steamPromptMatch, setSteamPromptMatch] = useState<AutopilotMatch | null>(null);
  const [faceitMissing, setFaceitMissing] = useState<FaceitMissingState | null>(null);
  const [matchErrors, setMatchErrors] = useState<Readonly<Record<string, string>>>({});
  const [scanError, setScanError] = useState<string | null>(null);

  if (!desktop) return null;

  const visibleMatches = (matchesQuery.data?.matches ?? []).filter((m) => m.status !== 'dismissed');

  const handleScan = async (): Promise<void> => {
    setScanError(null);
    try {
      await scanMutation.mutateAsync();
    } catch {
      setScanError('No se pudo buscar partidas nuevas en este momento.');
    }
  };

  const handleDismiss = async (id: string): Promise<void> => {
    setDismissingId(id);
    try {
      await dismissMutation.mutateAsync(id);
    } finally {
      setDismissingId(null);
    }
  };

  const handleImport = async (match: AutopilotMatch): Promise<void> => {
    setImportingId(match.id);
    setFaceitMissing((cur) => (cur?.matchId === match.id ? null : cur));
    setMatchErrors((cur) => {
      const next = { ...cur };
      delete next[match.id];
      return next;
    });
    try {
      const res = await importMutation.mutateAsync({ id: match.id });
      if (res.kind === 'needCredentials') {
        setSteamPromptMatch(match);
        return;
      }
      if (res.kind === 'faceitDemoMissing') {
        setFaceitMissing({
          matchId: match.id,
          roomUrl: res.roomUrl ?? match.faceitRoomUrl,
          message: res.message,
        });
        return;
      }
      if (res.kind === 'offline') {
        setMatchErrors((cur) => ({ ...cur, [match.id]: `El servicio local de ${BRAND_NAME} no está en marcha.` }));
        return;
      }
      if (res.kind === 'unavailable' || res.kind === 'failed') {
        setMatchErrors((cur) => ({ ...cur, [match.id]: res.message }));
      }
    } finally {
      setImportingId(null);
    }
  };

  let content: ReactNode;
  if (matchesQuery.isLoading) {
    content = (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Surface level="z2" className="h-28 animate-pulse" />
      </div>
    );
  } else if (visibleMatches.length === 0) {
    content = (
      <Surface level="z1" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-(--sp-ink-2)">
        <span>
          No hay partidas nuevas pendientes. Conecta tu historial de Steam o sigue jugadores en FACEIT para detectarlas aquí.
        </span>
        <Button asChild variant="ghost" size="sm">
          <Link href="/settings#steam">Conectar cuentas</Link>
        </Button>
      </Surface>
    );
  } else {
    content = (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visibleMatches.map((match) => (
          <AutopilotMatchCard
            key={match.id}
            match={match}
            importing={importingId === match.id}
            dismissing={dismissingId === match.id}
            faceitMissing={faceitMissing?.matchId === match.id ? faceitMissing : null}
            errorMessage={matchErrors[match.id] ?? null}
            onImport={(m) => void handleImport(m)}
            onDismiss={(id) => void handleDismiss(id)}
          />
        ))}
      </div>
    );
  }

  return (
    <section aria-labelledby="inicio-autopilot-heading" className="flex flex-col gap-3">
      <div id="inicio-autopilot-heading">
        <SectionHeader
          title="Partidas nuevas"
          count={visibleMatches.length > 0 ? visibleMatches.length : undefined}
          description="Detección en segundo plano de Steam y jugadores seguidos de FACEIT. Nunca abre CS2 sin tu clic."
          actions={
            <div className="flex items-center gap-2">
              <Button asChild variant="ghost" size="sm">
                <Link href="/settings#autopilot">Configurar</Link>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={scanMutation.isPending}
                loadingText="Buscando…"
                onClick={() => void handleScan()}
              >
                <RefreshCw aria-hidden className="size-3.5" />
                Buscar ahora
              </Button>
            </div>
          }
        />
      </div>

      {scanError !== null ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          {scanError}
        </p>
      ) : null}

      {content}

      <AutopilotSteamDialog
        match={steamPromptMatch}
        onOpenChange={(open) => {
          if (!open) setSteamPromptMatch(null);
        }}
        onImported={() => {
          void matchesQuery.refetch();
        }}
      />
    </section>
  );
}
