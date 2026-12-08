'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Hourglass, Radar, RefreshCw, TriangleAlert } from 'lucide-react';
import {
  TACTICAL_STATES,
  fetchTacticalStatus,
  isServiceUnavailableError,
  startTacticalAnalysis,
} from '@/lib/api/tactical';
import type { TacticalStatus } from '@/lib/api/tactical';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { EmptyState } from '@/components/records/empty-state';
import { LoadErrorState } from '@/components/records/load-error-state';
import { TacticalAnalysis } from '@/components/tactical/tactical-analysis';
import { TacticalWorkspaceSkeleton } from '@/components/tactical/tactical-workspace-skeleton';
import { Button } from '@/components/ui/button';
import { loadErrorMessage } from '@/lib/load-error';
import { isTacticalSettled, resolveTacticalPollInterval } from '@/lib/studio-query/poll-cadence';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { stateLabel } from '@/lib/tactical-labels';

export function TacticalWorkspace({ jobId }: { jobId: string }): ReactNode {
  const queryClient = useQueryClient();
  const activity = useStudioActivity();
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const { data, error, refetch } = useQuery<TacticalStatus>({
    queryKey: studioQueryKeys.tactical.status(jobId),
    queryFn: () => fetchTacticalStatus(jobId),
    refetchOnWindowFocus: (query) => !isTacticalSettled(query.state.data?.state),
    refetchInterval: (query) =>
      resolveTacticalPollInterval({
        windowActive: activity.windowActive,
        state: query.state.data?.state,
        sseConnected: activity.sseConnected,
      }),
  });

  const status = data ?? null;
  const offline = error !== null && isServiceUnavailableError(error);

  const start = useCallback(async () => {
    setStarting(true);
    setStartError(null);
    try {
      const next = await startTacticalAnalysis(jobId);
      queryClient.setQueryData(studioQueryKeys.tactical.status(jobId), next);
    } catch (err) {
      setStartError(loadErrorMessage({ error: err, lead: 'No se pudo empezar el análisis.' }));
    } finally {
      setStarting(false);
    }
  }, [jobId, queryClient]);

  const retryStatus = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <div className="flex flex-col gap-6">
      <TacticalBody
        jobId={jobId}
        status={status}
        offline={offline}
        starting={starting}
        startError={startError}
        onStart={start}
        onRetry={retryStatus}
      />
    </div>
  );
}

function TacticalBody({
  jobId,
  status,
  offline,
  starting,
  startError,
  onStart,
  onRetry,
}: {
  jobId: string;
  status: TacticalStatus | null;
  offline: boolean;
  starting: boolean;
  startError: string | null;
  onStart: () => void;
  onRetry: () => void;
}): ReactNode {
  if (status === null) {
    if (offline) {
      return <LoadErrorState kind="offline" title="No se pudo leer el análisis de la demo" onRetry={onRetry} />;
    }
    return <TacticalWorkspaceSkeleton />;
  }

  switch (status.state) {
    case TACTICAL_STATES.none:
      return <TacticalStartPanel starting={starting} error={startError} onStart={onStart} />;
    case TACTICAL_STATES.queued:
    case TACTICAL_STATES.running:
      return <TacticalRunningPanel status={status} />;
    case TACTICAL_STATES.failed:
      return (
        <TacticalFailurePanel
          reason={status.error ?? 'El análisis falló sin motivo registrado.'}
          starting={starting}
          error={startError}
          onRetry={onStart}
        />
      );
    case TACTICAL_STATES.ready:
      return <TacticalAnalysis source={{ kind: 'job', id: jobId }} generatedAt={status.generated_at} />;
  }
}

function TacticalStartPanel({
  starting,
  error,
  onStart,
}: {
  starting: boolean;
  error: string | null;
  onStart: () => void;
}): ReactNode {
  return (
    <EmptyState
      icon={Radar}
      title="Esta demo aún no está analizada"
      description={
        'El análisis vuelve a leer la demo completa para clasificar cada ronda y reconstruir las posiciones. Lleva un rato, por eso solo empieza cuando tú lo pides. Se hace una vez y queda guardado.'
      }
      actions={
        <Button
          onClick={onStart}
          disabled={starting}
          className="font-display"
        >
          <Radar aria-hidden />
          {starting ? 'Enviando…' : 'Analizar'}
        </Button>
      }
      note={error ? <span className="text-destructive">{error}</span> : 'Análisis local · sin subir nada'}
    />
  );
}

function TacticalRunningPanel({ status }: { status: TacticalStatus }): ReactNode {
  // Same frame as the not-started and failed states, so the panel does not jump as the state moves on.
  return (
    <div aria-live="polite">
      <EmptyState
        icon={Hourglass}
        title={stateLabel(status.state)}
        description="Se está leyendo la demo para clasificar las rondas y reconstruir las posiciones. Esta página se actualiza sola al terminar."
      />
    </div>
  );
}

function TacticalFailurePanel({
  reason,
  starting,
  error,
  onRetry,
}: {
  reason: string;
  starting: boolean;
  error: string | null;
  onRetry: () => void;
}): ReactNode {
  return (
    <EmptyState
      icon={TriangleAlert}
      title="El análisis falló"
      description={
        <span className="font-mono text-body-sm break-words text-destructive">{reason}</span>
      }
      actions={
        <Button
          onClick={onRetry}
          disabled={starting}
          className="font-display"
        >
          <RefreshCw aria-hidden />
          {starting ? 'Enviando…' : 'Reintentar análisis'}
        </Button>
      }
      note={error ? <span className="text-destructive">{error}</span> : undefined}
    />
  );
}
