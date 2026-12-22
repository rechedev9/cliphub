'use client';

import { useCallback, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import type { StreamJob } from '@/lib/api/streams';
import { uploadProgress, type UploadProgress } from '@/lib/api/upload';
import { loadErrorMessage } from '@/lib/load-error';
import { streamImportErrorMessage, streamSourceUrlError } from '@/lib/streams/import';
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import {
  useCreateStreamFromFileMutation,
  useCreateStreamFromUrlMutation,
  useDeleteStreamJobMutation,
  useStreamJobs,
} from '@/lib/studio-query/use-streams';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { CreationLayout } from '@/components/ds/creation-layout';
import { LoadErrorPanel } from '@/components/produce/workspace-status';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';
import { StreamProjectCard } from '@/components/streams/stream-project-card';
import { StreamSourcePanel, type StreamImportError } from '@/components/streams/stream-source-panel';

export default function StreamsPage(): ReactNode {
  const router = useRouter();
  const createFromUrl = useCreateStreamFromUrlMutation();
  const createFromFile = useCreateStreamFromFileMutation();
  const deleteStreamJob = useDeleteStreamJobMutation();

  const [sourceUrl, setSourceUrl] = useState('');
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<StreamImportError | null>(null);

  const jobsQuery = useStreamJobs();

  const jobs = jobsQuery.data ?? null;
  const submitting = createFromUrl.isPending || createFromFile.isPending;

  const open = useCallback((job: StreamJob) => router.push(`/streams/${job.id}`), [router]);

  const submitUrl = useCallback(async () => {
    const trimmed = sourceUrl.trim();
    const invalid = streamSourceUrlError(trimmed);
    if (invalid) {
      setError({ source: 'url', message: invalid });
      return;
    }
    setError(null);
    try {
      const created = await createFromUrl.mutateAsync({ sourceUrl: trimmed });
      open(created);
    } catch (err) {
      setError({ source: 'url', message: streamImportErrorMessage(err, 'url') });
    }
  }, [sourceUrl, createFromUrl, open]);

  const submitFile = useCallback(
    async (file: File) => {
      setError(null);
      setUpload(uploadProgress(0, file.size));
      try {
        const created = await createFromFile.mutateAsync({
          file,
          input: { title: file.name.replace(/\.[^.]+$/, ''), onUploadProgress: setUpload },
        });
        open(created);
      } catch (err) {
        setError({ source: 'file', message: streamImportErrorMessage(err, 'file') });
        setUpload(null);
      }
    },
    [createFromFile, open],
  );

  const handleDelete = useCallback(
    async (jobId: string) => {
      await deleteStreamJob.mutateAsync(jobId);
    },
    [deleteStreamJob],
  );

  let listContent: ReactNode = null;
  if (jobs === null && jobsQuery.error) {
    listContent = (
      <LoadErrorPanel
        error={jobsQuery.error}
        title="No se pudieron leer tus proyectos de stream"
        onRetry={() => void jobsQuery.refetch()}
      />
    );
  } else if (jobs !== null) {
    listContent = (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4">
        {jobs.map((job) => (
          <StreamProjectCard key={job.id} job={job} onOpen={() => open(job)} onDelete={handleDelete} />
        ))}
      </ul>
    );
  }

  return (
    <CreationLayout stepper={<WorkspaceStepper flow={CREATE_FLOW.stream} step={0} />}>
      <StreamSourcePanel
        sourceUrl={sourceUrl}
        submitting={submitting}
        upload={upload}
        error={error}
        onSourceUrlChange={(value) => {
          setSourceUrl(value);
          if (error?.source === 'url') setError(null);
        }}
        onSubmitUrl={() => void submitUrl()}
        onSubmitFile={(file) => void submitFile(file)}
      />
      {(jobs === null ? jobsQuery.error !== null : jobs.length > 0) ? (
        <section aria-labelledby="stream-projects-title" className="mt-4 flex flex-col gap-3 border-t border-(--sp-hairline) pt-5">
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
      ) : null}
    </CreationLayout>
  );
}
