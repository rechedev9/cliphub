'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Film } from 'lucide-react';
import { streamsApi, type StreamJob, type StreamPlayScan } from '@/lib/api/streams';
import { STREAMS_HREF, streamEditorHref } from '@/lib/clips/routes';
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import { scanVoiceSettings } from '@/lib/streams/detection';
import { streamHasSource } from '@/lib/streams/list';
import { errorMessage } from '@/lib/streams/plan';
import { streamDocumentTitle, streamTitle } from '@/lib/streams/title';
import { STUDIO_POLL_INTERVALS } from '@/lib/studio-query/activity';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useStartStreamPlayScanMutation } from '@/lib/studio-query/use-streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { useDocumentTitle, useRouteTitle } from '@/components/shell/route-title';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { FormatStageArtwork } from '@/components/produce/format-stage-artwork';
import { LoadErrorPanel, OperationProgress } from '@/components/produce/workspace-status';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';
import { StreamSummaryCard } from '@/components/streams/stream-summary';

const POLL_MS = 2000;
const SCAN_FAIL_MESSAGE = 'No pudimos buscar jugadas. Vuelve a intentarlo.';

function SummaryPlays({ jobId, title }: { jobId: string; title?: string }): ReactNode {
  const queryClient = useQueryClient();
  const { windowActive, captureActive } = useStudioActivity();
  const startScanMutation = useStartStreamPlayScanMutation();
  const autoStarted = useRef(false);

  const playsQuery = useQuery<StreamPlayScan>({
    queryKey: studioQueryKeys.streams.plays(jobId),
    queryFn: () => streamsApi.getPlays(jobId),
    refetchInterval: (query) => {
      if (!windowActive || query.state.data?.status !== 'running') return false;
      return captureActive ? STUDIO_POLL_INTERVALS.captureActiveMs : POLL_MS;
    },
  });

  const scan = playsQuery.data ?? null;
  let requestError: string | null = null;
  if (playsQuery.error) requestError = errorMessage(playsQuery.error, SCAN_FAIL_MESSAGE);
  else if (startScanMutation.error) requestError = errorMessage(startScanMutation.error, SCAN_FAIL_MESSAGE);

  const start = () => {
    startScanMutation.mutate(
      {
        jobId,
        voice: scanVoiceSettings(scan?.voice),
      },
      {
        onSuccess: (started) => {
          queryClient.setQueryData(studioQueryKeys.streams.plays(jobId), started);
        },
      },
    );
  };

  useEffect(() => {
    if (scan?.status !== 'idle' || autoStarted.current) return;
    autoStarted.current = true;
    start();
  });

  if (scan?.status === 'done' && scan.plays.length > 0) {
    return <StreamSummaryCard jobId={jobId} title={title} plays={scan.plays} />;
  }

  const stepper = (
    <WorkspaceStepper
      flow={CREATE_FLOW.stream}
      step={4}
      backHref={STREAMS_HREF}
      backLabel="Tus proyectos"
      rightSlot={
        <Button asChild variant="secondary" size="sm">
          <Link href={streamEditorHref(jobId)}>Hacer Shorts</Link>
        </Button>
      }
    />
  );

  let inspectorContent: ReactNode;
  if (scan?.status === 'failed' || requestError) {
    inspectorContent = (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-xs text-(--sp-danger)">
          {requestError ?? scan?.error ?? SCAN_FAIL_MESSAGE}
        </p>
        <Button
          variant="primary"
          size="sm"
          loading={startScanMutation.isPending}
          onClick={start}
        >
          Volver a buscar
        </Button>
      </div>
    );
  } else if (scan?.status === 'done') {
    inspectorContent = (
      <EmptyState
        icon={<Film className="size-6" />}
        title="Sin jugadas detectadas"
        description="No hemos encontrado jugadas en este vídeo, así que no hay nada para el resumen. Puedes hacer Shorts marcando tus momentos a mano."
        action={
          <Button asChild variant="primary">
            <Link href={streamEditorHref(jobId)}>Hacer Shorts</Link>
          </Button>
        }
      />
    );
  } else if (scan === null || scan.status === 'idle') {
    inspectorContent = (
      <OperationProgress stage="Comprobando..." detail="Preparando la búsqueda de jugadas." />
    );
  } else {
    inspectorContent = (
      <OperationProgress
        stage="Buscando jugadas"
        detail="Analizando kills y picos de voz en el VOD."
        percent={Math.round((scan.progress ?? 0) * 100)}
        tone="brand"
      />
    );
  }

  return (
    <WorkspaceSplitLayout
      stepper={stepper}
      stage={
        <StageMonitor
          aspect="16:9"
          title={title ? `Resumen de ${title}` : 'Resumen del stream'}
          subtitle="Buscando jugadas del VOD"
        >
          <FormatStageArtwork format="stream" />
        </StageMonitor>
      }
      inspector={inspectorContent}
    />
  );
}

function SummaryUnavailable({ job }: { job: StreamJob }): ReactNode {
  const vod = job.source_kind === 'vod';
  return (
    <WorkspaceSplitLayout
      stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={4} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
      stage={
        <StageMonitor aspect="16:9" title="Resumen del stream" subtitle={streamTitle(job)}>
          <FormatStageArtwork format="stream" />
        </StageMonitor>
      }
      inspector={
        <EmptyState
          icon={<Film className="size-6" />}
          title={vod ? 'El vídeo aún no está en este PC' : 'Un clip corto no tiene resumen'}
          description={
            vod
              ? 'El resumen se hace con las jugadas del vídeo. Espera a que termine de descargarse.'
              : 'El resumen junta las jugadas de un VOD completo. Con un clip corto puedes hacer Shorts.'
          }
          action={
            <Button asChild variant="primary">
              <Link href={streamEditorHref(job.id)}>{vod ? 'Ver progreso' : 'Hacer Shorts'}</Link>
            </Button>
          }
        />
      }
    />
  );
}

export function StreamSummaryScreen({ jobId }: { jobId: string }): ReactNode {
  const jobQuery = useQuery<StreamJob | null>({
    queryKey: studioQueryKeys.streams.detail(jobId),
    queryFn: () => streamsApi.getJob(jobId),
  });

  const job = jobQuery.data;
  const title = job ? streamTitle(job) : undefined;
  useRouteTitle(title ? `Resumen de ${title}` : undefined);
  useDocumentTitle(title ? streamDocumentTitle(`Resumen de ${title}`) : undefined);

  if (jobQuery.error) {
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={4} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title="Resumen del stream" subtitle="Error al abrir">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={
          <LoadErrorPanel
            title="No se pudo abrir el resumen"
            error={errorMessage(jobQuery.error, 'No se pudo abrir ese stream.')}
            onRetry={() => void jobQuery.refetch()}
          />
        }
      />
    );
  }

  if (jobQuery.isLoading || job === undefined) {
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={4} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title="Resumen del stream" subtitle="Abriendo proyecto">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={<OperationProgress stage="Abriendo el resumen" detail="Cargando el stream y sus jugadas." />}
      />
    );
  }

  if (job === null) {
    return (
      <WorkspaceSplitLayout
        stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={4} backHref={STREAMS_HREF} backLabel="Tus proyectos" />}
        stage={
          <StageMonitor aspect="16:9" title="Resumen del stream" subtitle="Proyecto no encontrado">
            <FormatStageArtwork format="stream" />
          </StageMonitor>
        }
        inspector={
          <EmptyState
            icon={<AlertTriangle className="size-6" />}
            title="Ese stream ya no está"
            description="El trabajo no existe o se ha borrado. Vuelve a la lista para traer otro vídeo."
            action={
              <Button asChild variant="primary">
                <Link href={STREAMS_HREF}>Volver a Clips de stream</Link>
              </Button>
            }
          />
        }
      />
    );
  }

  if (job.source_kind !== 'vod' || !streamHasSource(job)) {
    return <SummaryUnavailable job={job} />;
  }

  return <SummaryPlays jobId={job.id} title={title} />;
}
