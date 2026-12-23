'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { HardDrive, Trash2 } from 'lucide-react';
import { bulkDeleteSummary, deleteCapturesErrorMessage, deleteFeedbackTone } from '@/lib/delete-error';
import { settleEach, withoutKeys } from '@/lib/settle-each';
import { captureRetentionNote, formatBytes, freeableJobs, type FreeableJob } from '@/lib/storage';
import { selectionState } from '@/lib/storage-files';
import { useMatches } from '@/lib/studio-query/use-demos';
import {
  useDeleteJobCapturesMutation,
  useSetCaptureRetentionMutation,
  useStorageUsage,
} from '@/lib/studio-query/use-storage';
import type { CountNoun } from '@/lib/records/selection';
import type { CaptureRetention } from '@/lib/api/storage';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { ConfirmDialog } from '@/components/ds/confirm-dialog';
import { EmptyState } from '@/components/ds/empty-state';
import { Input } from '@/components/ds/input';
import { SectionHeader } from '@/components/ds/section-header';
import { Surface } from '@/components/ds/surface';
import { RowCheckbox, SelectAll } from './storage-selection';

const CAPTURES_DELETE_WARNING =
  'Se borran las grabaciones de CS2 de esta demo completa. El vídeo final y sus versiones se quedan. Para editarlo habrá que volver a grabar sus rondas.';

const DEMO_COMPLETA: CountNoun = { one: 'demo completa', many: 'demos completas', feminine: true };

export function CaptureStorage(): ReactNode {
  const usageQuery = useStorageUsage();
  const matchesQuery = useMatches();
  const [freed, setFreed] = useState<{ text: string; failed: boolean } | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const deleteMutation = useDeleteJobCapturesMutation();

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
  const chosen = jobs.filter((job) => selected.has(job.jobId));
  const selection = selectionState(jobs, selected, { key: (job) => job.jobId, bytes: (job) => job.captureBytes });

  const toggle = (ids: readonly string[], on: boolean): void => {
    setSelected((current) => (on ? new Set([...current, ...ids]) : withoutKeys(current, ids)));
  };

  const deleteChosen = async (): Promise<void> => {
    setBulkBusy(true);
    setFreed(null);
    const { done, failed } = await settleEach(chosen, (job) => deleteMutation.mutateAsync(job.jobId));
    const bytes = done.reduce((sum, { value }) => sum + value, 0);
    const parts: string[] = [];
    if (done.length > 0) parts.push(`Capturas borradas: se han liberado ${formatBytes(bytes)}.`);
    if (failed[0]) {
      parts.push(bulkDeleteSummary({
        deleted: 0,
        failed: failed.length,
        noun: DEMO_COMPLETA,
        reason: deleteCapturesErrorMessage(failed[0].error),
      }));
    }
    setFreed({ text: parts.join(' '), failed: failed.length > 0 });
    setSelected((current) => withoutKeys(current, done.map(({ item }) => item.jobId)));
    setBulkBusy(false);
  };

  const onFreed = (job: FreeableJob, bytes: number): void => {
    setFreed({ text: `${job.label}: se han liberado ${formatBytes(bytes)}.`, failed: false });
  };

  const onRetentionSaved = (keep: number, bytes: number): void => {
    const which = keep === 1 ? 'del vídeo largo más reciente' : `de los ${keep} vídeos largos más recientes`;
    const kept = keep === 0 ? 'Studio ya no guarda capturas' : `Se guardan las capturas ${which}`;
    setFreed({ text: bytes > 0 ? `${kept}. Se han liberado ${formatBytes(bytes)}.` : `${kept}.`, failed: false });
  };

  return (
    <Surface level="z2" radius="card" className="flex flex-col gap-4 p-5" aria-labelledby="capture-storage-title">
      <SectionHeader
        className="sm:flex-nowrap"
        title="Capturas de demos completas"
        titleId="capture-storage-title"
        description={captureRetentionNote(retention)}
        actions={
          <>
            <SelectAll
              label="Seleccionar todas las capturas"
              selection={selection}
              onToggle={(on) => toggle(jobs.map((job) => job.jobId), on)}
              disabled={bulkBusy}
            />
            <Badge tone="neutral" mono>
              {formatBytes(usage.totalBytes)}
            </Badge>
          </>
        }
      />

      {retention ? (
        <RetentionControl key={retention.keep} retention={retention} onSaved={onRetentionSaved} />
      ) : null}

      {freed ? (
        <p role="status" className={`text-[13px] ${freed.failed ? 'text-(--sp-warning)' : 'text-(--sp-success)'}`}>
          {freed.text}
        </p>
      ) : null}

      {jobs.length > 0 ? (
        <Surface level="z1" radius="card" className="overflow-hidden">
          <ul className="divide-y divide-(--sp-hairline)" aria-label="Demos completas con capturas">
            {jobs.map((job) => (
              <CaptureRow
                key={job.jobId}
                job={job}
                onFreed={(bytes) => onFreed(job, bytes)}
                checked={selected.has(job.jobId)}
                onToggle={() => toggle([job.jobId], !selected.has(job.jobId))}
                disabled={bulkBusy}
              />
            ))}
          </ul>
          {chosen.length > 0 ? (
            <div
              role="region"
              aria-label="Selección de capturas"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-(--sp-hairline) bg-(--sp-surface-elevated)/40 px-4 py-3"
            >
              <span className="text-[13px] text-(--sp-ink-1)">
                {`Capturas elegidas: ${chosen.length} · ${formatBytes(selection.bytes)}`}
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" disabled={bulkBusy} onClick={() => setSelected(new Set())}>
                  Cancelar selección
                </Button>
                <ConfirmDialog
                  title={`Borrar capturas elegidas: ${chosen.length} · ${formatBytes(selection.bytes)}`}
                  description={
                    <>
                      Se borran las grabaciones de CS2 de estas demos completas. Los vídeos finales y sus versiones se quedan. Para editarlos habrá que volver a grabar sus rondas.
                      <span className="mt-2 block max-h-[30vh] overflow-y-auto">
                        {chosen.map((job) => (
                          <span className="block py-1" key={job.jobId}>{job.label} · {formatBytes(job.captureBytes)}</span>
                        ))}
                      </span>
                    </>
                  }
                  confirmLabel="Borrar capturas"
                  pendingLabel="Borrando…"
                  tone="destructive"
                  onConfirm={deleteChosen}
                  trigger={
                    <Button type="button" variant="destructive" size="sm" loading={bulkBusy}>
                      <Trash2 aria-hidden className="size-3.5" />
                      Borrar capturas
                    </Button>
                  }
                />
              </div>
            </div>
          ) : null}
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

function CaptureRow({ job, onFreed, ...rowSelection }: {
  job: FreeableJob;
  onFreed: (bytes: number) => void;
  checked: boolean;
  onToggle: () => void;
  disabled: boolean;
}): ReactNode {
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
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
          <RowCheckbox name={job.label} {...rowSelection} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[13px] font-medium text-(--sp-ink-1)">{job.label}</span>
            <span className="font-mono text-xs text-(--sp-ink-3) tabular-nums">
              Capturas {formatBytes(job.captureBytes)} · Render {formatBytes(job.renderBytes)}
            </span>
          </span>
        </label>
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
