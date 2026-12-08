'use client';

import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, FileVideo, Loader2, X } from 'lucide-react';
import type { DemoPlayer, RosterMatch } from '@/lib/api/types';
import type { LibraryMatch } from '@/lib/api/library';
import { formatUploadBytes, uploadSent, type UploadProgress } from '@/lib/api/upload';
import { PRODUCE_FORMAT, type ProduceFormat } from '@/lib/clips/routes';
import { prettyMapName } from '@/lib/format';
import type { CREATE_FLOW } from '@/lib/produce/create-flow';
import { FLOW_HOME_DESCRIPTION, FLOW_HOME_TITLE } from '@/lib/produce/copy';
import { pickerScore } from '@/lib/produce/picker-teams';
import { useMatches } from '@/lib/studio-query/use-demos';
import { cn } from '@/lib/utils';
import { MapCover } from '@/components/brand/map-cover';
import { DemoSourceHelp } from '@/components/onboarding/demo-source-help';
import { RecentSteamMatches } from '@/components/onboarding/recent-matches';
import { ShareCodeDoor } from '@/components/onboarding/share-code-door';
import { DemoUrlDoor } from '@/components/produce/demo-url-door';
import { Badge } from '@/components/ds/badge';
import { Button, DS_FOCUS_RING } from '@/components/ds/button';
import { ProgressBar } from '@/components/ds/progress-bar';
import { StageMonitor } from '@/components/ds/stage-monitor';
import { Surface } from '@/components/ds/surface';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import { DemoList } from '@/components/produce/demo-list';
import { FormatStageArtwork } from '@/components/produce/format-stage-artwork';
import { OperationProgress } from '@/components/produce/workspace-status';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';
import { DemoDropzone } from '@/components/upload/demo-dropzone';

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

const SOURCE_KIND = { file: 'file', steam: 'steam', url: 'url' } as const;
type SourceKind = (typeof SOURCE_KIND)[keyof typeof SOURCE_KIND];

function matchLine(match: RosterMatch | null, library: LibraryMatch | null): string | null {
  const score = pickerScore({ match, library });
  if (match === null || score === null) return null;
  return `${prettyMapName(match.map)} · ${score[0].score} : ${score[1].score} · ${match.rounds} rondas`;
}

export function IdleWorkspace({
  format,
  flowName,
  error,
  warningBanner,
  onFiles,
}: {
  format: ProduceFormat;
  flowName: typeof CREATE_FLOW.short | typeof CREATE_FLOW.full;
  error: string | null;
  warningBanner: ReactNode;
  onFiles: (files: File[]) => void;
}): ReactNode {
  const matchesQuery = useMatches();
  const [demoCount, setDemoCount] = useState<number | null>(null);
  const [source, setSource] = useState<SourceKind>(SOURCE_KIND.file);
  const hasDemos = demoCount !== null && demoCount > 0;
  const steamOpen = source === SOURCE_KIND.steam;
  const urlOpen = source === SOURCE_KIND.url;
  const isShort = format === PRODUCE_FORMAT.short;
  const readyMatchCount = (matchesQuery.data ?? []).filter(
    (m) => m.status === 'parsed' || m.status === 'done' || m.status === 'recorded' || m.status === 'composed',
  ).length;

  const sourceToggles = (
    <>
      <Button
        type="button"
        variant={hasDemos ? 'ghost' : 'secondary'}
        size="sm"
        aria-expanded={steamOpen}
        aria-controls="steam-import"
        onClick={() => setSource(steamOpen ? SOURCE_KIND.file : SOURCE_KIND.steam)}
      >
        Importar desde Steam
      </Button>
      <Button
        type="button"
        variant={hasDemos ? 'ghost' : 'secondary'}
        size="sm"
        aria-expanded={urlOpen}
        aria-controls="url-import"
        onClick={() => setSource(urlOpen ? SOURCE_KIND.file : SOURCE_KIND.url)}
      >
        Importar desde URL
      </Button>
    </>
  );

  return (
    <WorkspaceSplitLayout
      stepper={
        <WorkspaceStepper
          flow={flowName}
          step={0}
          rightSlot={
            <div className="flex items-center gap-2">
              <Badge tone="neutral" mono size="sm">
                {isShort ? '9:16 · 1080×1920' : '16:9 · 1920×1080'}
              </Badge>
              <Badge tone="brand" dot size="sm">
                {isShort ? 'Short / Lote' : 'POV / Serie BO3'}
              </Badge>
            </div>
          }
        />
      }
      stage={
        <div className="flex flex-col gap-6">
          {warningBanner}
          <StageMonitor
            aspect={isShort ? '9:16' : '16:9'}
            interactiveTilt
            title={FLOW_HOME_TITLE[format]}
            subtitle={FLOW_HOME_DESCRIPTION[format]}
            headerActions={
              <Badge tone="neutral" size="sm" mono>
                {isShort ? 'Vertical 9:16' : 'Panorámico 16:9'}
              </Badge>
            }
            footer={
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {isShort ? (
                    <>
                      <Badge tone="neutral" size="sm">
                        Jugadas y kills
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        Lote Auto-Shorts
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        Subtítulos y música
                      </Badge>
                    </>
                  ) : (
                    <>
                      <Badge tone="neutral" size="sm">
                        Partida entera POV
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        HUD / TrueView
                      </Badge>
                      <Badge tone="neutral" size="sm">
                        Segunda cámara y series
                      </Badge>
                    </>
                  )}
                </div>
                <span className="font-mono text-xs tabular-nums text-(--sp-ink-3)">
                  {readyMatchCount > 0 ? `${readyMatchCount} demos listas` : 'Paso 1 · Demo'}
                </span>
              </>
            }
          >
            <FormatStageArtwork format={isShort ? 'short' : 'full'} />
          </StageMonitor>

          <DemoList format={format} onCount={setDemoCount} />
        </div>
      }
      inspector={
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
              {isShort ? 'Cargar demo para Short' : 'Cargar demo completa'}
            </h1>
            <p className="text-xs leading-relaxed text-(--sp-ink-2)">
              {isShort
                ? 'Suelta una o varias demos (.dem, .zst, .zip, .rar) para extraer jugadas y montar Shorts verticales.'
                : 'Suelta una partida o una serie BO3/BO5 (.dem, .zst, .zip, .rar) para preparar el vídeo 16:9.'}
            </p>
          </div>

          <DemoDropzone
            onFiles={onFiles}
            minHeightClass={hasDemos ? 'min-h-44' : 'min-h-52'}
            tile={{
              tone: format,
              title: hasDemos ? 'Suelta aquí otra demo' : 'Suelta aquí tu demo de CS2',
              strong: !hasDemos,
              actions: sourceToggles,
            }}
          />

          {error ? <ErrorBanner message={error} /> : null}

          {urlOpen ? <DemoUrlDoor format={format} onClose={() => setSource(SOURCE_KIND.file)} /> : null}

          {steamOpen ? (
            <Surface
              level="z3"
              radius="card"
              id="steam-import"
              aria-labelledby="steam-import-title"
              className="flex flex-col gap-4 p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="steam-import-title" className="text-[14px] font-semibold text-(--sp-ink-1)">
                  Importar desde Steam
                </h2>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Cerrar la importación desde Steam"
                  onClick={() => setSource(SOURCE_KIND.file)}
                >
                  <X aria-hidden />
                </Button>
              </div>
              <ShareCodeDoor format={format} />
              <RecentSteamMatches format={format} />
            </Surface>
          ) : null}

          {hasDemos ? (
            <details className="group/source">
              <summary
                className={cn(
                  'flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-[var(--sp-radius-control)] px-1 text-xs font-medium text-(--sp-ink-2) hover:text-(--sp-ink-1) [&::-webkit-details-marker]:hidden',
                  DS_FOCUS_RING,
                )}
              >
                ¿Dónde consigo una demo?
                <ChevronDown aria-hidden className="size-3.5 shrink-0 transition-transform group-open/source:rotate-180" />
              </summary>
              <div className="mt-2">
                <DemoSourceHelp titled={false} />
              </div>
            </details>
          ) : (
            <DemoSourceHelp />
          )}
        </div>
      }
      inspectorFooter={
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-(--sp-ink-3)">
            {demoCount === null
              ? 'Comprobando demos locales…'
              : `${demoCount} ${demoCount === 1 ? 'demo' : 'demos'} en este PC`}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setSource(steamOpen ? SOURCE_KIND.file : SOURCE_KIND.steam)}
          >
            {steamOpen ? 'Ocultar Steam' : 'Código CSGO-'}
          </Button>
        </div>
      }
    />
  );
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
