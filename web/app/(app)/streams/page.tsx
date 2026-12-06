'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Film } from 'lucide-react';
import { streamsApi, type StreamJob, type StreamSourceKind } from '@/lib/api/streams';
import { uploadProgress, type UploadProgress } from '@/lib/api/upload';
import { sortStreamJobs, streamListCadence } from '@/lib/streams/list';
import { isStreamURLValidationError } from '@/lib/streams/plan';
import { loadErrorMessage } from '@/lib/load-error';
import { streamImportErrorMessage, streamSourceUrlError } from '@/lib/streams/import';
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import {
  useCreateStreamFromFileMutation,
  useCreateStreamFromUrlMutation,
  useDeleteStreamJobMutation,
} from '@/lib/studio-query/use-streams';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { FormatStageArtwork } from '@/components/produce/format-stage-artwork';
import { LoadErrorPanel, OperationProgress } from '@/components/produce/workspace-status';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';
import { StreamProjectCard } from '@/components/streams/stream-project-card';
import { STREAM_IMPORT_FORM_ID, StreamSourcePanel, type StreamImportError } from '@/components/streams/stream-source-panel';

const POLL_FAST_MS = 1500;
const POLL_IDLE_MS = 10000;

export default function StreamsPage(): ReactNode {
  const router = useRouter();
  const { windowActive, captureActive } = useStudioActivity();
  const createFromUrl = useCreateStreamFromUrlMutation();
  const createFromFile = useCreateStreamFromFileMutation();
  const deleteStreamJob = useDeleteStreamJobMutation();

  const [sourceUrl, setSourceUrl] = useState('');
  const [title, setTitle] = useState('');
  const [sourceKind, setSourceKind] = useState<StreamSourceKind>('vod');
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<StreamImportError | null>(null);

  const jobsQuery = useQuery<StreamJob[]>({
    queryKey: studioQueryKeys.streams.list,
    queryFn: async () => sortStreamJobs(await streamsApi.listJobs()),
    refetchInterval: (query) => {
      if (!windowActive || captureActive) return false;
      const list = query.state.data ?? [];
      return streamListCadence(list) === 'fast' ? POLL_FAST_MS : POLL_IDLE_MS;
    },
  });

  const jobs = jobsQuery.data ?? null;
  const submitting = createFromUrl.isPending || createFromFile.isPending;

  const open = useCallback((job: StreamJob) => router.push(`/streams/${job.id}`), [router]);

  const submitUrl = useCallback(async () => {
    const trimmed = sourceUrl.trim();
    const invalid = streamSourceUrlError(trimmed, sourceKind);
    if (invalid) {
      setError({ source: 'url', message: invalid });
      return;
    }
    setError(null);
    try {
      const created = await createFromUrl.mutateAsync({
        sourceUrl: trimmed,
        title: title.trim() || undefined,
        sourceKind,
      });
      open(created);
    } catch (err) {
      setError({ source: 'url', message: streamImportErrorMessage(err, 'url') });
    }
  }, [sourceUrl, title, sourceKind, createFromUrl, open]);

  const submitFile = useCallback(
    async (file: File) => {
      setError(null);
      setUpload(uploadProgress(0, file.size));
      try {
        const created = await createFromFile.mutateAsync({
          file,
          input: { title: title.trim() || undefined, sourceKind, onUploadProgress: setUpload },
        });
        open(created);
      } catch (err) {
        setError({ source: 'file', message: streamImportErrorMessage(err, 'file') });
        setUpload(null);
      }
    },
    [title, sourceKind, createFromFile, open],
  );

  const handleDelete = useCallback(
    async (jobId: string) => {
      await deleteStreamJob.mutateAsync(jobId);
    },
    [deleteStreamJob],
  );

  let listContent: ReactNode;
  if (jobs === null && jobsQuery.error) {
    listContent = (
      <LoadErrorPanel
        error={jobsQuery.error}
        title="No se pudieron leer tus proyectos de stream"
        onRetry={() => void jobsQuery.refetch()}
      />
    );
  } else if (jobs === null) {
    listContent = <OperationProgress stage="Cargando tus proyectos" detail="Consultando la biblioteca local." />;
  } else if (jobs.length === 0) {
    listContent = (
      <EmptyState
        icon={<Film className="size-6" />}
        title="Aún no tienes proyectos de stream"
        description="Importa un enlace de VOD o clip, o sube un MP4 desde el panel derecho."
      />
    );
  } else {
    listContent = (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4">
        {jobs.map((job) => (
          <StreamProjectCard key={job.id} job={job} onOpen={() => open(job)} onDelete={handleDelete} />
        ))}
      </ul>
    );
  }

  return (
    <WorkspaceSplitLayout
      stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={0} />}
      stage={
        <div className="flex min-w-0 flex-col gap-6">
          <StageMonitor
            aspect="16:9"
            title="Clips de stream"
            subtitle={sourceKind === 'vod' ? 'VOD completo · detección de jugadas y voz' : 'Clip · vertical directo'}
          >
            <FormatStageArtwork format="stream" />
          </StageMonitor>

          <section aria-labelledby="stream-projects-title" className="flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <h2 id="stream-projects-title" className="font-display text-sm font-semibold text-(--sp-ink-1)">
                Tus proyectos
              </h2>
              {jobs !== null ? <Badge size="sm">{jobs.length}</Badge> : null}
            </div>
            {jobs !== null && jobsQuery.error ? (
              <p role="alert" className="flex flex-wrap items-center gap-3 text-xs text-(--sp-warning)">
                <AlertTriangle aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  {loadErrorMessage({ error: jobsQuery.error, lead: 'No se pudo actualizar la lista.' })}
                </span>
                <Button type="button" variant="secondary" size="sm" onClick={() => void jobsQuery.refetch()}>
                  Reintentar
                </Button>
              </p>
            ) : null}
            {listContent}
          </section>
        </div>
      }
      inspector={
        <StreamSourcePanel
          sourceKind={sourceKind}
          sourceUrl={sourceUrl}
          title={title}
          submitting={submitting}
          upload={upload}
          error={error}
          onSourceUrlChange={(value) => {
            setSourceUrl(value);
            if (isStreamURLValidationError(error?.message ?? null)) setError(null);
          }}
          onSourceKindChange={(kind) => {
            setSourceKind(kind);
            setError(null);
          }}
          onTitleChange={setTitle}
          onSubmitUrl={() => void submitUrl()}
          onSubmitFile={(file) => void submitFile(file)}
        />
      }
      inspectorFooter={
        <Button
          type="submit"
          form={STREAM_IMPORT_FORM_ID}
          variant="primary"
          disabled={submitting}
          loading={submitting && upload === null}
          loadingText="Importando..."
          className="w-full"
        >
          Importar
          <ArrowRight aria-hidden />
        </Button>
      }
    />
  );
}
