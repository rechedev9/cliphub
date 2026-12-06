'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { HardDrive, Trash2 } from 'lucide-react';
import { deleteCapturesErrorMessage, deleteFeedbackTone } from '@/lib/delete-error';
import { captureRetentionNote, formatBytes, freeableJobs, type FreeableJob } from '@/lib/storage';
import { useMatches } from '@/lib/studio-query/use-demos';
import {
  useDeleteJobCapturesMutation,
  useSetCaptureRetentionMutation,
  useStorageUsage,
} from '@/lib/studio-query/use-storage';
import type { CaptureRetention } from '@/lib/api/storage';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { EmptyState } from '@/components/ds/empty-state';
import { Input } from '@/components/ds/input';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';

const CAPTURES_DELETE_WARNING =
  'Se borran las grabaciones de CS2 de esta demo completa. El vídeo final y sus versiones se quedan. Para editarlo habrá que volver a grabar sus rondas.';

export function CaptureStorage(): ReactNode {
  const usageQuery = useStorageUsage();
  const matchesQuery = useMatches();
  const [freed, setFreed] = useState<string | null>(null);

  if (usageQuery.isLoading && usageQuery.data === undefined) {
    return (
      <Surface level="z2" radius="card" className="space-y-3 p-5">
        <div className="h-5 w-52 animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        <div className="h-14 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
        <div className="h-16 w-full animate-pulse rounded-[var(--sp-radius-control)] bg-(--sp-surface-elevated)" />
      </Surface>
    );
  }

  if (usageQuery.isError && usageQuery.data === undefined) {
    return (
      <EmptyState
        icon={<HardDrive />}
        title="No se pudo leer el espacio que usa Studio"
        description="Comprueba que Studio sigue en marcha e inténtalo de nuevo."
        action={
          <Button type="button" variant="secondary" onClick={() => void usageQuery.refetch()}>
            Reintentar
          </Button>
        }
      />
    );
  }

  const usage = usageQuery.data;
  if (!usage) return null;
  const jobs = freeableJobs(usage, matchesQuery.data ?? []);
  const retention = usage.captureRetention;

  const onFreed = (job: FreeableJob, bytes: number): void => {
    setFreed(`${job.label}: se han liberado ${formatBytes(bytes)}.`);
  };

  const onRetentionSaved = (keep: number, bytes: number): void => {
    const which = keep === 1 ? 'del vídeo largo más reciente' : `de los ${keep} vídeos largos más recientes`;
    const kept = keep === 0 ? 'Studio ya no guarda capturas' : `Se guardan las capturas ${which}`;
    setFreed(bytes > 0 ? `${kept}. Se han liberado ${formatBytes(bytes)}.` : `${kept}.`);
  };

  return (
    <Surface level="z2" radius="card" className="flex flex-col gap-4 p-5" aria-labelledby="capture-storage-title">
      <SectionHeader
        title="Capturas de demos completas"
        titleId="capture-storage-title"
        description={captureRetentionNote(retention)}
        actions={
          <Badge tone="neutral" mono>
            {formatBytes(usage.totalBytes)}
          </Badge>
        }
      />

      {retention ? (
        <RetentionControl key={retention.keep} retention={retention} onSaved={onRetentionSaved} />
      ) : null}

      {freed ? (
        <p role="status" className="text-[13px] text-(--sp-success)">
          {freed}
        </p>
      ) : null}

      {jobs.length > 0 ? (
        <Surface level="z1" radius="card" className="overflow-hidden">
          <ul className="divide-y divide-(--sp-hairline)" aria-label="Demos completas con capturas">
            {jobs.map((job) => (
              <CaptureRow key={job.jobId} job={job} onFreed={(bytes) => onFreed(job, bytes)} />
            ))}
          </ul>
        </Surface>
      ) : (
        <Surface level="z1" radius="card" className="px-4 py-3 text-[13px] text-(--sp-ink-2)">
          No hay capturas pendientes de liberar.
        </Surface>
      )}
    </Surface>
  );
}

function RetentionControl({ retention, onSaved }: {
  retention: CaptureRetention;
  onSaved: (keep: number, freedBytes: number) => void;
}): ReactNode {
  const [value, setValue] = useState(String(retention.keep));
  const [error, setError] = useState<string | null>(null);
  const mutation = useSetCaptureRetentionMutation();

  useEffect(() => {
    setValue(String(retention.keep));
  }, [retention.keep]);

  const keep = /^[0-9]{1,2}$/.test(value) ? Number(value) : Number.NaN;
  const valid = Number.isInteger(keep) && keep <= retention.max;
  const lowering = valid && keep < retention.keep && !retention.keepsAll;

  const save = async (): Promise<void> => {
    if (!valid || mutation.isPending) return;
    setError(null);
    try {
      const freedBytes = await mutation.mutateAsync(keep);
      onSaved(keep, freedBytes);
    } catch {
      setError('No se pudo guardar. Comprueba que Studio sigue abierto e inténtalo de nuevo.');
    }
  };

  return (
    <Surface level="z1" radius="card" className="flex flex-col gap-2.5 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label htmlFor="capture-retention" className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[13px] font-semibold text-(--sp-ink-1)">Capturas guardadas</span>
          <span className="text-xs text-(--sp-ink-2)">
            Cuántos de los vídeos largos más recientes conservan sus capturas, de 0 a {retention.max}.
          </span>
        </label>
        <div className="flex items-center gap-2">
          <Input
            id="capture-retention"
            type="number"
            inputMode="numeric"
            min={0}
            max={retention.max}
            step={1}
            value={value}
            disabled={mutation.isPending}
            aria-invalid={!valid}
            onChange={(event) => setValue(event.target.value)}
            className="w-20 font-mono tabular-nums"
          />
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={!valid || keep === retention.keep}
            loading={mutation.isPending}
            loadingText="Guardando…"
            onClick={() => void save()}
          >
            Guardar
          </Button>
        </div>
      </div>
      {lowering ? (
        <div className="flex items-center gap-2">
          <Badge tone="warning">Aviso</Badge>
          <p className="text-xs text-(--sp-warning)">
            Al guardar se borran ahora las capturas de los vídeos largos que quedan fuera. Editarlos volverá a grabar sus rondas.
          </p>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-(--sp-danger)">
          {error}
        </p>
      ) : null}
    </Surface>
  );
}

function CaptureRow({ job, onFreed }: { job: FreeableJob; onFreed: (bytes: number) => void }): ReactNode {
  const [error, setError] = useState<string | null>(null);
  const deleteMutation = useDeleteJobCapturesMutation();

  const confirm = async (): Promise<void> => {
    setError(null);
    try {
      const bytes = await deleteMutation.mutateAsync(job.jobId);
      onFreed(bytes);
    } catch (err) {
      setError(deleteCapturesErrorMessage(err));
    }
  };

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13px] font-medium text-(--sp-ink-1)">{job.label}</span>
          <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">
            Capturas {formatBytes(job.captureBytes)} · Render {formatBytes(job.renderBytes)}
          </span>
        </div>
        <ConfirmDialog
          title={`Borrar capturas de ${job.label}`}
          description={CAPTURES_DELETE_WARNING}
          confirmLabel="Borrar capturas"
          pendingLabel="Borrando…"
          tone="destructive"
          onConfirm={confirm}
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="hover:bg-(--sp-danger)/12 hover:text-(--sp-danger)"
            >
              <Trash2 aria-hidden className="size-3.5" />
              Borrar capturas
            </Button>
          }
        />
      </div>
      {error ? (
        <p
          role="status"
          className={deleteFeedbackTone(error) === 'notice' ? 'text-xs text-(--sp-ink-2)' : 'text-xs text-(--sp-danger)'}
        >
          {error}
        </p>
      ) : null}
    </li>
  );
}
