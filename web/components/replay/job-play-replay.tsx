'use client';

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Hourglass, Radar, RefreshCw, TriangleAlert } from 'lucide-react';
import {
  TACTICAL_STATES,
  fetchTacticalStatus,
  isServiceUnavailableError,
  startTacticalAnalysis,
  type TacticalStatus,
} from '@/lib/api/tactical';
import type { JobReplayTarget, ReplayRef } from '@/lib/analysis/replay-link';
import { SHORTS_HREF } from '@/lib/clips/routes';
import { currentEdition } from '@/lib/edition-routes';
import { prettyMapName } from '@/lib/format';
import { loadErrorMessage } from '@/lib/load-error';
import { BRAND_NAME, PRODUCT_NAME } from '@/lib/product-name';
import { analysisErrorMessage, loadAnalysis, type LoadedAnalysis } from '@/lib/replay/loaded-analysis';
import { isTacticalSettled, resolveTacticalPollInterval } from '@/lib/studio-query/poll-cadence';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { stateLabel } from '@/lib/tactical-labels';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { EmptyState } from '@/components/records/empty-state';
import { LoadErrorState } from '@/components/records/load-error-state';
import { useDocumentTitle, useRouteTitle } from '@/components/shell/route-title';
import { TacticalWorkspaceSkeleton } from '@/components/tactical/tactical-workspace-skeleton';
import { Button } from '@/components/ui/button';
import { LazyReplayWorkspace } from './lazy-replay-workspace';

export function JobPlayReplay({ target }: { target: JobReplayTarget }): ReactNode {
  const desktop = currentEdition() === 'desktop';
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useRouteTitle(`Ronda ${target.round} · Replay`);
  useDocumentTitle(`Ronda ${target.round} · Replay · ${BRAND_NAME}`);

  const { data, error, refetch } = useQuery<TacticalStatus>({
    queryKey: studioQueryKeys.tactical.status(target.jobId),
    queryFn: () => fetchTacticalStatus(target.jobId),
    enabled: desktop,
    refetchOnWindowFocus: (query) => !isTacticalSettled(query.state.data?.state),
    refetchInterval: (query) =>
      resolveTacticalPollInterval({
        windowActive: activity.windowActive,
        state: query.state.data?.state,
      }),
  });

  const start = useCallback(async () => {
    setStarting(true);
    setStartError(null);
    try {
      const next = await startTacticalAnalysis(target.jobId);
      queryClient.setQueryData(studioQueryKeys.tactical.status(target.jobId), next);
    } catch (err) {
      setStartError(loadErrorMessage({ error: err, lead: 'No se pudo empezar el análisis.' }));
    } finally {
      setStarting(false);
    }
  }, [queryClient, target.jobId]);

  if (!desktop) {
    return (
      <EmptyState
        icon={Radar}
        title={`Replay disponible en ${PRODUCT_NAME}`}
        description="La repetición en 2D de una jugada en preparación solo está disponible en la aplicación de escritorio."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/replay">Ir al Replay</Link>
          </Button>
        }
      />
    );
  }

  const status = data ?? null;
  if (status === null) {
    if (error !== null && isServiceUnavailableError(error)) {
      return <LoadErrorState kind="offline" title="No se pudo leer el análisis de la demo" onRetry={() => void refetch()} />;
    }
    return <TacticalWorkspaceSkeleton />;
  }

  switch (status.state) {
    case TACTICAL_STATES.none:
      return (
        <EmptyState
          icon={Radar}
          title="Esta demo aún no está analizada en 2D"
          description="El análisis reconstruye las posiciones de todos los jugadores y granadas para reproducir la jugada en 2D."
          actions={
            <Button onClick={start} disabled={starting} className="font-display">
              <Radar aria-hidden />
              {starting ? 'Enviando…' : 'Analizar'}
            </Button>
          }
          note={startError ? <span className="text-destructive">{startError}</span> : 'Análisis local · sin subir nada'}
        />
      );
    case TACTICAL_STATES.queued:
    case TACTICAL_STATES.running:
      return (
        <div aria-live="polite">
          <EmptyState
            icon={Hourglass}
            title={stateLabel(status.state)}
            description="Se está leyendo la demo para reconstruir las posiciones en 2D. Esta página se actualiza sola al terminar."
          />
        </div>
      );
    case TACTICAL_STATES.failed:
      return (
        <EmptyState
          icon={TriangleAlert}
          title="El análisis falló"
          description={<span className="font-mono text-body-sm break-words text-destructive">{status.error ?? 'El análisis falló sin motivo registrado.'}</span>}
          actions={
            <Button onClick={start} disabled={starting} className="font-display">
              <RefreshCw aria-hidden />
              {starting ? 'Enviando…' : 'Reintentar análisis'}
            </Button>
          }
          note={startError ? <span className="text-destructive">{startError}</span> : undefined}
        />
      );
    case TACTICAL_STATES.ready:
      return <ReadyJobReplay target={target} />;
  }
}

function ReadyJobReplay({ target }: { target: JobReplayTarget }): ReactNode {
  const [selectedRound, setSelectedRound] = useState<number>(target.round);
  const { data: analysis, error, refetch } = useQuery<LoadedAnalysis>({
    queryKey: studioQueryKeys.tactical.analysis(target.jobId),
    queryFn: () => loadAnalysis({ kind: 'job', id: target.jobId }),
    staleTime: Infinity,
  });

  const entries = useMemo<ReplayRef[]>(() => {
    if (analysis === undefined) {
      return [
        target.fromTick !== undefined
          ? { matchId: target.jobId, round: target.round, tick: target.fromTick }
          : { matchId: target.jobId, round: target.round },
      ];
    }
    return analysis.doc.rounds.map((round) =>
      round.number === target.round && target.fromTick !== undefined
        ? { matchId: target.jobId, round: round.number, tick: target.fromTick }
        : { matchId: target.jobId, round: round.number },
    );
  }, [analysis, target]);

  const index = useMemo(() => {
    const found = entries.findIndex((entry) => entry.round === selectedRound);
    return found < 0 ? 0 : found;
  }, [entries, selectedRound]);

  const focusPlayers = useMemo(() => (target.steamId ? [target.steamId] : undefined), [target.steamId]);
  const seed = useMemo(
    () => (analysis === undefined ? undefined : { id: target.jobId, analysis }),
    [analysis, target.jobId],
  );

  if (error !== null) {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="No se pudo abrir el Replay 2D"
        description={<span className="font-mono text-body-sm break-words text-destructive">{analysisErrorMessage(error)}</span>}
        actions={
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            <RefreshCw aria-hidden />
            Reintentar
          </Button>
        }
      />
    );
  }

  if (analysis === undefined) return <TacticalWorkspaceSkeleton />;

  const mapTitle = analysis.doc.demo.map ? prettyMapName(analysis.doc.demo.map) : undefined;

  return (
    <LazyReplayWorkspace
      source="job"
      entries={entries}
      index={index}
      onIndexChange={(next) => {
        const picked = entries[next];
        if (picked !== undefined) setSelectedRound(picked.round);
      }}
      seed={seed}
      title={mapTitle}
      focusPlayers={focusPlayers}
      back={{ href: `${SHORTS_HREF}/${encodeURIComponent(target.jobId)}`, label: 'Volver al editor' }}
    />
  );
}
