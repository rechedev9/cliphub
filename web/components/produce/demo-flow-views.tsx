'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, FileVideo, Loader2 } from 'lucide-react';
import type { DemoPlayer, RosterMatch } from '@/lib/api/types';
import type { LibraryMatch } from '@/lib/api/library';
import { formatUploadBytes, uploadSent, type UploadProgress } from '@/lib/api/upload';
import { PRODUCE_FORMAT, type ProduceFormat } from '@/lib/clips/routes';
import { prettyMapName } from '@/lib/format';
import { pickerScore } from '@/lib/produce/picker-teams';
import { MapCover } from '@/components/brand/map-cover';
import { Badge } from '@/components/ds/badge';
import { ProgressBar } from '@/components/ds/progress-bar';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { Surface } from '@/components/ds/surface';
import { OperationProgress } from '@/components/produce/workspace-status';

export type ScanRow =
  | { fileName: string; status: 'scanning' }
  | { fileName: string; status: 'scanned'; jobId: string; players: DemoPlayer[]; match?: RosterMatch }
  | { fileName: string; status: 'error'; reason?: string };

export type ParseRow = {
  jobId: string;
  label: string;
  status: 'parsing' | 'done' | 'skipped' | 'error';
  reason?: string;
};

function matchLine(match: RosterMatch | null, library: LibraryMatch | null): string | null {
  const score = pickerScore({ match, library });
  if (match === null || score === null) return null;
  return `${prettyMapName(match.map)} · ${score[0].score} : ${score[1].score} · ${match.rounds} rondas`;
}

export function ErrorBanner({ message }: { message: string }): ReactNode {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3.5 py-2.5 text-xs text-(--sp-danger)"
    >
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function ScannedDemoLine({
  fileName,
  match,
  library,
  withScore,
}: {
  fileName: string | null;
  match: RosterMatch | null;
  library: LibraryMatch | null;
  withScore: boolean;
}): ReactNode {
  const line = withScore ? matchLine(match, library) : null;
  if (fileName === null && line === null) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-(--sp-ink-2)">
      <span aria-hidden className="h-5 w-9 shrink-0 overflow-hidden rounded-[4px]">
        <MapCover map={match?.map ?? ''} />
      </span>
      {fileName === null ? null : <span className="min-w-0 truncate font-mono text-(--sp-ink-1)">{fileName}</span>}
      {line === null ? null : <span className="tabular-nums">{line}</span>}
    </div>
  );
}

export function SingleDemoProgress({
  format,
  label,
  fileName,
  upload = null,
}: {
  format: ProduceFormat;
  label: string;
  fileName: string | null;
  upload?: UploadProgress | null;
}): ReactNode {
  const uploading = upload !== null && !uploadSent(upload);
  return (
    <StageMonitor
      aspect={format === PRODUCE_FORMAT.short ? '9:16' : '16:9'}
      title={uploading ? 'Subiendo la demo…' : label}
      subtitle={fileName ?? undefined}
    >
      <div
        role={uploading ? undefined : 'status'}
        aria-live={uploading ? undefined : 'polite'}
        className="flex size-full flex-col items-center justify-center gap-4 px-6 text-center"
      >
        <span className="grid size-12 place-items-center rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-1)">
          <Loader2 aria-hidden className="size-5 animate-spin text-(--sp-brand-pulse)" />
        </span>
        {fileName ? (
          <p className="inline-flex max-w-full items-center gap-2 font-mono text-xs text-(--sp-ink-2)">
            <FileVideo aria-hidden className="size-4 shrink-0" />
            <span className="truncate">{fileName}</span>
          </p>
        ) : null}
        <div className="w-full max-w-72 text-left">
          {uploading ? (
            <OperationProgress stage="Subiendo" percent={upload.percent} detail={formatUploadBytes(upload)} />
          ) : (
            <ProgressBar indeterminate tone="brand" size="sm" label={label} />
          )}
        </div>
      </div>
    </StageMonitor>
  );
}

export function ScanRowList({ rows }: { rows: ScanRow[] }): ReactNode {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <p className="mb-1 text-xs text-(--sp-ink-3)">Escaneando {rows.length} demos</p>
      {rows.map((row, i) => (
        <Surface
          key={`${row.fileName}-${i}`}
          level="z2"
          radius="card"
          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <FileVideo aria-hidden className="size-4 shrink-0 text-(--sp-ink-3)" />
            <span className="min-w-0 truncate font-mono text-xs text-(--sp-ink-1)">{row.fileName}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {row.status === 'scanned' && row.match ? (
              <span className="font-mono text-xs tabular-nums text-(--sp-ink-2)">
                {row.match.scoreT}-{row.match.scoreCt}
              </span>
            ) : null}
            <ScanRowStatus row={row} />
          </div>
        </Surface>
      ))}
    </div>
  );
}

function ScanRowStatus({ row }: { row: ScanRow }): ReactNode {
  if (row.status === 'scanning') {
    return (
      <Badge tone="brand" dot pulse size="sm">
        Escaneando
      </Badge>
    );
  }
  if (row.status === 'scanned') {
    return (
      <Badge tone="success" size="sm">
        <CheckCircle2 aria-hidden className="size-3" />
        {row.match ? prettyMapName(row.match.map) : 'Escaneada'}
      </Badge>
    );
  }
  return (
    <Badge tone="danger" size="sm" className="max-w-[12rem]">
      <AlertTriangle aria-hidden className="size-3 shrink-0" />
      <span className="min-w-0 truncate" title={row.reason}>
        {row.reason ?? 'Error'}
      </span>
    </Badge>
  );
}

export function ParseRowList({ rows }: { rows: ParseRow[] }): ReactNode {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-2">
      <p className="mb-1 text-xs text-(--sp-ink-3)">
        {rows.some((row) => row.status === 'parsing') ? 'Analizando las jugadas en cada mapa' : 'Resultado por mapa'}
      </p>
      {rows.map((row) => (
        <div key={row.jobId} className="flex flex-col gap-1">
          <Surface level="z2" radius="card" className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="min-w-0 truncate text-[13px] font-medium text-(--sp-ink-1)">{row.label}</span>
            <ParseRowStatus status={row.status} />
          </Surface>
          {row.reason ? <p className="px-2 text-xs text-(--sp-danger)">{row.reason}</p> : null}
        </div>
      ))}
    </div>
  );
}

function ParseRowStatus({ status }: { status: ParseRow['status'] }): ReactNode {
  switch (status) {
    case 'parsing':
      return (
        <Badge tone="brand" dot pulse size="sm">
          Analizando
        </Badge>
      );
    case 'done':
      return (
        <Badge tone="success" size="sm">
          Lista
        </Badge>
      );
    case 'skipped':
      return (
        <Badge tone="neutral" size="sm">
          Sin este jugador
        </Badge>
      );
    case 'error':
      return (
        <Badge tone="danger" size="sm">
          Error
        </Badge>
      );
  }
}
