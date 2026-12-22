'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronLeft, SearchX, Unplug, X } from 'lucide-react';
import { api } from '@/lib/api';
import { ROSTER_READY_STATUSES, SCAN_PENDING_STATUSES, type DemoPlayer, type RosterMatch } from '@/lib/api/types';
import { uploadProgress, type UploadProgress } from '@/lib/api/upload';
import { aggregateGroupedSeriesRoster } from '@/lib/api/series-roster';
import { getFaceitScoreboard, type FaceitScoreboard } from '@/lib/api/faceit-scoreboard';
import { getLibraryJobDemo, getLibraryMatch, type LibraryMatch } from '@/lib/api/library';
import { MATCH_STATUS_SCANNED } from '@/lib/clips/hub';
import {
  FLOW_QUERY,
  flowHref,
  isJobIdParam,
  PRODUCE_FORMAT,
  produceHref,
  seriesHref,
  type ProduceFormat,
} from '@/lib/clips/routes';
import {
  DEMO_EMPTY_ROSTER_HINT,
  DEMO_SCAN_FAIL_HINT,
  DEMO_SERVICE_OFFLINE_HINT,
  demoParseError,
  demoScanError,
  demoSeriesParseError,
  isDemoServiceUnavailable,
} from '@/lib/demo-parse-flow';
import { prettyMapName } from '@/lib/format';
import { MapCover } from '@/components/brand/map-cover';
import { classifyFullDemoLoadFailure, fullDemoEmptyState, type FullDemoLoadFailure } from '@/lib/full-demo';
import { CREATE_FLOW } from '@/lib/produce/create-flow';
import { getOriginPick, isSamePick } from '@/lib/produce/origin-pick';
import { FLOW_HOME_DESCRIPTION, FLOW_HOME_TITLE, FLOW_TITLE, PRODUCE_MATCH_MISSING } from '@/lib/produce/copy';
import { groupSeriesDemos } from '@/lib/series-grouping';
import { seriesTitle } from '@/lib/series-status';
import { studioQueryKeys } from '@/lib/studio-query/query-keys';
import { useParseDemoMutation, useScanDemoMutation } from '@/lib/studio-query/use-demos';
import { useStudioActivity } from '@/components/providers/studio-activity-provider';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { EmptyState } from '@/components/ds/empty-state';
import { Surface } from '@/components/ds/surface';
import { WorkspaceSplitLayout } from '@/components/ds/workspace-split-layout';
import {
  ErrorBanner,
  ParseRowList,
  ScannedDemoLine,
  ScanRowList,
  SingleDemoProgress,
  type ParseRow,
  type ScanRow,
} from '@/components/produce/demo-flow-views';
import { MatchPicker } from '@/components/produce/match-picker';
import { WorkspaceStepper } from '@/components/produce/workspace-stepper';
import { PlayerPicker } from '@/components/upload/player-picker';

type Stage = 'idle' | 'scanning' | 'picking' | 'parsing';
type ResumeFailure = Exclude<FullDemoLoadFailure, null> | 'missing' | null;

const IMPORT_POLL_MS = 1500;
const IMPORT_RETRY_MS = 10000;
const FACEIT_WAIT_MS = 4000;
const ZERO_PLAYERS_HINT = 'Sin jugadores. ¿Seguro que es una demo de CS2?';
const PICK_TITLE = '¿De quién es el vídeo?';
const PICK_DESCRIPTION = {
  short: 'Un jugador, o de 2 a 5 del mismo equipo para mezclar sus jugadas. Después podrás revisar el contenido antes de crearlo.',
  full: 'Elige un jugador para grabar la partida entera desde su vista o un resumen con sus kills, o de 2 a 5 del mismo equipo para un resumen con sus mejores jugadas.',
} as const;
const PICK_SHARED_NOTE = {
  short: 'El jugador que elijas también queda elegido para la demo completa de esta partida. Puedes cambiarlo desde la tarjeta de la demo.',
  full: 'El jugador que elijas también queda elegido para los Shorts de esta partida. Puedes cambiarlo desde la tarjeta de la demo.',
} as const satisfies Record<ProduceFormat, string>;
const SERIES_NOTE = 'En una serie prepararás un vídeo por mapa después del análisis.';

async function readLibraryMatch(jobId: string): Promise<LibraryMatch | null> {
  try {
    const demo = await getLibraryJobDemo(jobId);
    return demo?.match_id === undefined ? null : await getLibraryMatch(demo.match_id);
  } catch {
    return null;
  }
}

function rowLabel(row: Extract<ScanRow, { status: 'scanned' }>): string {
  return row.match ? prettyMapName(row.match.map) : row.fileName;
}

export type DemoFlowQuery = Record<string, string | string[] | undefined>;

export function DemoFlow({ format, query }: { format: ProduceFormat; query: DemoFlowQuery }): ReactNode {
  const router = useRouter();
  const activity = useStudioActivity();
  const scanDemoMutation = useScanDemoMutation();
  const parseDemoMutation = useParseDemoMutation();
  const jobParam = query[FLOW_QUERY.job];
  const homeHref = flowHref(format);
  const resuming = jobParam !== undefined;
  const resumeJobId = isJobIdParam(jobParam) ? jobParam : null;
  const fromParam = query[FLOW_QUERY.from];
  const originJobId = resuming && isJobIdParam(fromParam) ? fromParam : null;

  const [stage, setStage] = useState<Stage>(resuming ? 'scanning' : 'idle');
  const [resumeFailure, setResumeFailure] = useState<ResumeFailure>(resuming && resumeJobId === null ? 'missing' : null);
  const [seriesId, setSeriesId] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [players, setPlayers] = useState<DemoPlayer[]>([]);
  const [match, setMatch] = useState<RosterMatch | null>(null);
  const [faceitBoard, setFaceitBoard] = useState<{ jobId: string; board: FaceitScoreboard | null } | null>(null);
  const faceitSettled = useRef<string | null>(null);
  const [originPick, setOriginPick] = useState<{ jobId: string; pick: string[] | null } | null>(null);
  const originReady = originJobId === null || originPick?.jobId === originJobId;
  const originShown = originPick !== null && originPick.jobId === originJobId ? originPick.pick : null;
  const [scanRows, setScanRows] = useState<ScanRow[]>([]);
  const [parseRows, setParseRows] = useState<ParseRow[]>([]);
  const seriesMode = scanRows.length > 0;
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const reset = useCallback((message: string | null) => {
    setError(message);
    setWarning(null);
    setStage('idle');
    setSeriesId(null);
    setFileName(null);
    setUpload(null);
    setJobId(null);
    setPlayers([]);
    setMatch(null);
    setScanRows([]);
    setParseRows([]);
  }, []);

  const runScan = useCallback(
    async (file: File) => {
      setError(null);
      setWarning(null);
      setFileName(file.name);
      setUpload(uploadProgress(0, file.size));
      setStage('scanning');
      try {
        const scan = await scanDemoMutation.mutateAsync({ file, opts: { onUploadProgress: setUpload } });
        setUpload(null);
        if (scan.players.length === 0) {
          reset(DEMO_EMPTY_ROSTER_HINT);
          return;
        }
        setJobId(scan.jobId);
        setPlayers(scan.players);
        setMatch(scan.match ?? null);
        setStage('picking');
      } catch (err) {
        reset(demoScanError(err));
      }
    },
    [reset, scanDemoMutation],
  );

  const onPickPlayers = useCallback(
    async ([steamId, ...teammates]: string[]) => {
      if (stage !== 'picking' || seriesMode || !jobId || !steamId) return;
      if (originJobId !== null && originShown !== null && isSamePick(originShown, [steamId, ...teammates])) {
        router.push(produceHref(originJobId, format));
        return;
      }
      setError(null);
      setStage('parsing');
      try {
        const parsed = await parseDemoMutation.mutateAsync({ jobId, steamId, teammates });
        router.push(produceHref(parsed.id, format));
      } catch (err) {
        setStage('picking');
        setError(demoParseError(err));
      }
    },
    [stage, seriesMode, jobId, router, format, originJobId, originShown, parseDemoMutation],
  );

  const runSeriesScan = useCallback(
    async (files: File[]) => {
      const sid = crypto.randomUUID();
      setError(null);
      setWarning(null);
      setSeriesId(sid);
      setScanRows(files.map((f) => ({ fileName: f.name, status: 'scanning' })));
      setStage('scanning');

      let sawOffline = false;
      const settle = files.map((file, i) =>
        scanDemoMutation
          .mutateAsync({ file, opts: { seriesId: sid } })
          .then((scan): ScanRow => {
            if (scan.players.length === 0) return { fileName: file.name, status: 'error', reason: ZERO_PLAYERS_HINT };
            const row: ScanRow = { fileName: file.name, status: 'scanned', jobId: scan.jobId, players: scan.players };
            if (scan.match) row.match = scan.match;
            return row;
          })
          .catch((err): ScanRow => {
            if (isDemoServiceUnavailable(err)) sawOffline = true;
            return { fileName: file.name, status: 'error', reason: demoScanError(err) };
          })
          .then((row) => {
            setScanRows((prev) => {
              const next = [...prev];
              next[i] = row;
              return next;
            });
            return row;
          }),
      );

      const rows = await Promise.all(settle);
      const scanned = rows.filter((r) => r.status === 'scanned');
      const failed = rows.filter((r) => r.status === 'error');

      if (scanned.length === 0) {
        const reasons = new Set(failed.map((r) => r.reason));
        const shared = reasons.size === 1 ? [...reasons][0] : undefined;
        const allFailed =
          shared && shared !== DEMO_SCAN_FAIL_HINT
            ? shared
            : 'No se pudo escanear ninguna de las demos. Prueba con otros archivos .dem.';
        reset(sawOffline ? DEMO_SERVICE_OFFLINE_HINT : allFailed);
        return;
      }
      if (failed.length > 0) {
        setWarning(
          `No se pudieron escanear ${failed.length} de ${rows.length} demos: ${failed.map((r) => r.fileName).join(', ')}.`,
        );
      }
      setStage('picking');
    },
    [reset, scanDemoMutation],
  );

  const scannedRows = useMemo(
    () => scanRows.filter((r): r is Extract<ScanRow, { status: 'scanned' }> => r.status === 'scanned'),
    [scanRows],
  );
  const logicalMapGroups = useMemo(() => groupSeriesDemos(scannedRows), [scannedRows]);
  const aggregated = useMemo(() => aggregateGroupedSeriesRoster(scannedRows), [scannedRows]);

  const onPickSeries = useCallback(
    async (steamId: string) => {
      if (stage !== 'picking' || !seriesMode || !seriesId) return;
      setError(null);
      const rows: ParseRow[] = scannedRows.map((r) => {
        const hasPlayer = r.players.some((p) => p.steamId === steamId);
        return { jobId: r.jobId, label: rowLabel(r), status: hasPlayer ? 'parsing' : 'skipped' };
      });
      setParseRows(rows);
      setStage('parsing');

      const finished = await Promise.all(
        rows.map(async (row): Promise<ParseRow> => {
          if (row.status === 'skipped') return row;
          let next: ParseRow;
          try {
            await parseDemoMutation.mutateAsync({ jobId: row.jobId, steamId });
            next = { ...row, status: 'done' };
          } catch (err) {
            next = { ...row, status: 'error', reason: demoSeriesParseError(err) };
          }
          setParseRows((prev) => prev.map((item) => (item.jobId === row.jobId ? next : item)));
          return next;
        }),
      );

      if (finished.some((row) => row.status === 'done')) {
        router.push(seriesHref(seriesId, format));
      } else {
        setError('No se pudo completar el análisis de ningún mapa. Consulta el estado de la serie o vuelve a cargar las demos.');
      }
    },
    [stage, seriesMode, seriesId, scannedRows, router, format, parseDemoMutation],
  );

  const onFiles = useCallback(
    (files: File[]) => {
      if (stage !== 'idle' || files.length === 0) return;
      if (files.length === 1) void runScan(files[0]);
      else void runSeriesScan(files);
    },
    [stage, runScan, runSeriesScan],
  );

  useEffect(() => {
    if (stage !== 'picking' || seriesMode || jobId === null || faceitSettled.current === jobId) return;
    const controller = new AbortController();
    const settle = (board: FaceitScoreboard | null) => {
      if (controller.signal.aborted || faceitSettled.current === jobId) return;
      faceitSettled.current = jobId;
      setFaceitBoard({ jobId, board });
    };
    const timer = setTimeout(() => {
      settle(null);
      controller.abort();
    }, FACEIT_WAIT_MS);
    void getFaceitScoreboard(jobId, controller.signal).then(settle);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [stage, seriesMode, jobId]);

  const [libraryMatch, setLibraryMatch] = useState<{ jobId: string; match: LibraryMatch | null } | null>(null);
  useEffect(() => {
    if (stage !== 'picking' || seriesMode || jobId === null) return;
    let active = true;
    const settle = (found: LibraryMatch | null) => {
      if (active) setLibraryMatch((current) => (current?.jobId === jobId ? current : { jobId, match: found }));
    };
    const timer = setTimeout(() => settle(null), FACEIT_WAIT_MS);
    void readLibraryMatch(jobId).then(settle);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [stage, seriesMode, jobId]);

  const libraryReady = libraryMatch !== null && libraryMatch.jobId === jobId;
  const libraryShown = libraryReady ? libraryMatch.match : null;
  const faceitReady = faceitBoard !== null && faceitBoard.jobId === jobId;
  const faceitShown = faceitBoard !== null && faceitBoard.jobId === jobId ? faceitBoard.board : null;

  useEffect(() => {
    if (originJobId === null) return;
    const controller = new AbortController();
    void getOriginPick(originJobId, controller.signal).then((pick) => {
      if (!controller.signal.aborted) setOriginPick({ jobId: originJobId, pick });
    });
    return () => controller.abort();
  }, [originJobId]);

  const scanQuery = useQuery({
    queryKey: studioQueryKeys.jobs.scan(resumeJobId ?? ''),
    queryFn: () => api.getScan(resumeJobId ?? ''),
    enabled: resumeJobId !== null,
    refetchInterval: (q) => {
      if (!activity.windowActive) return false;
      if (q.state.error) return IMPORT_RETRY_MS;
      const scan = q.state.data;
      if (scan && SCAN_PENDING_STATUSES.has(scan.status)) {
        return activity.sseConnected ? 60_000 : IMPORT_POLL_MS;
      }
      return false;
    },
  });

  useEffect(() => {
    if (resumeJobId === null) return;
    if (scanQuery.isError) {
      setResumeFailure(classifyFullDemoLoadFailure(scanQuery.error));
      return;
    }
    if (!scanQuery.isFetched) return;
    const scan = scanQuery.data;
    setResumeFailure(null);
    if (scan === null || scan === undefined) {
      setResumeFailure('missing');
    } else if (SCAN_PENDING_STATUSES.has(scan.status)) {
      setStage('scanning');
    } else if (!ROSTER_READY_STATUSES.has(scan.status)) {
      setResumeFailure('error');
    } else if (scan.status !== MATCH_STATUS_SCANNED) {
      router.replace(produceHref(resumeJobId, format));
    } else if (scan.players.length === 0) {
      setResumeFailure('error');
    } else {
      setJobId(resumeJobId);
      setPlayers(scan.players);
      setMatch(scan.match ?? null);
      setStage('picking');
    }
  }, [resumeJobId, scanQuery.isError, scanQuery.error, scanQuery.isFetched, scanQuery.data, router, format]);

  const leave = useCallback(() => {
    if (resuming) router.push(homeHref);
    else reset(null);
  }, [resuming, router, homeHref, reset]);

  const mapCount = logicalMapGroups.length;
  let title: string = FLOW_HOME_TITLE[format];
  let description: string = FLOW_HOME_DESCRIPTION[format];
  if (resuming) {
    title = PICK_TITLE;
    if (resumeFailure !== null) description = 'No pudimos recuperar los jugadores de esta partida.';
    else description = PICK_DESCRIPTION[format];
  } else if (seriesMode) {
    if (stage === 'scanning') {
      title = 'Escaneando la serie';
      description = `Escaneando ${scanRows.length} demos de la serie…`;
    } else {
      title = seriesTitle(mapCount);
      description =
        stage === 'picking'
          ? `Elige al jugador para buscar sus jugadas en ${scannedRows.map(rowLabel).join(', ')}.`
          : 'Analizando las jugadas del jugador en cada mapa…';
    }
  } else if (stage === 'picking' || stage === 'parsing') {
    title = PICK_TITLE;
    description = PICK_DESCRIPTION[format];
  }

  if (stage === 'parsing') {
    title = error ? 'No se pudo completar el análisis' : 'Analizando las jugadas';
    description = error
      ? 'Revisa el resultado de cada mapa antes de continuar.'
      : 'Estamos preparando el contenido del jugador que has elegido.';
  }

  let progressStep = 0;
  if (stage === 'picking' || stage === 'parsing' || (stage === 'scanning' && resuming)) progressStep = 1;

  const atHome = stage === 'idle' && !resuming;
  const flowName = format === PRODUCE_FORMAT.short ? CREATE_FLOW.short : CREATE_FLOW.full;

  const warningBanner = warning ? (
    <Surface
      level="z2"
      radius="control"
      role="alert"
      className="flex items-start justify-between gap-3 border-(--sp-warning)/45 bg-(--sp-warning)/10 px-3.5 py-2.5 text-xs text-(--sp-warning)"
    >
      <span className="min-w-0 self-center">{warning}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Descartar aviso"
        onClick={() => setWarning(null)}
        className="text-(--sp-warning) hover:text-(--sp-ink-1)"
      >
        <X className="size-4" />
      </Button>
    </Surface>
  ) : null;

  if (atHome) {
    return (
      <MatchPicker
        format={format}
        error={error}
        warningBanner={warningBanner}
        onFiles={onFiles}
      />
    );
  }

  const chosen = !seriesMode && match !== null ? [{ art: <MapCover map={match.map} />, label: prettyMapName(match.map) }] : undefined;

  const stepper = (
    <WorkspaceStepper
      flow={flowName}
      pictures={chosen}
      step={progressStep}
      targets={[{ onSelect: leave }]}
      backLabel={FLOW_TITLE[format]}
      onBack={leave}
      rightSlot={
        <Badge tone="neutral" mono size="sm">
          {format === PRODUCE_FORMAT.short ? '9:16 · Vertical' : '16:9 · Horizontal'}
        </Badge>
      }
    />
  );

  if (resumeFailure !== null) {
    const empty = resumeEmptyState(resumeFailure);
    const Icon = empty.icon;
    return (
      <WorkspaceSplitLayout
        stepper={stepper}
        stage={
          <EmptyState
            icon={<Icon />}
            title={empty.title}
            description={empty.description}
            action={
              <Button type="button" variant="primary" onClick={() => router.push(homeHref)}>
                <ChevronLeft aria-hidden />
                {FLOW_TITLE[format]}
              </Button>
            }
          />
        }
        inspector={
          <div className="flex flex-col gap-3">
            <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">{title}</h1>
            <p className="text-[13px] text-(--sp-ink-2)">{description}</p>
          </div>
        }
      />
    );
  }

  const pickingReady = stage === 'picking' && (seriesMode || (faceitReady && originReady && libraryReady));

  if (pickingReady) {
    const pickerProps = seriesMode
      ? {
          players: aggregated,
          purpose: (format === PRODUCE_FORMAT.full ? 'full-demo' : 'highlights') as 'full-demo' | 'highlights',
          allowDestinationSwitch: false,
          onPick: onPickSeries,
          seriesMapCount: mapCount,
          onCancel: leave,
          tone: format,
        }
      : {
          players,
          purpose: (format === PRODUCE_FORMAT.full ? 'full-demo' : 'highlights') as 'full-demo' | 'highlights',
          tone: format,
          allowDestinationSwitch: false,
          onPick: (steamId: string) => onPickPlayers([steamId]),
          onPickMany: onPickPlayers,
          match: match ?? undefined,
          onCancel: leave,
          faceit: faceitShown,
          initialPick: originShown,
          library: libraryShown,
        };

    return (
      <PlayerPicker
        {...pickerProps}
        renderSplit={({ stage: rostersStage, inspector: pickerInspector, inspectorFooter: pickerFooter }) => (
          <WorkspaceSplitLayout
            stepper={stepper}
            stage={
              <div className="flex flex-col gap-4">
                {warningBanner}
                {error ? <ErrorBanner message={error} /> : null}
                {rostersStage}
              </div>
            }
            inspector={
              <div className="flex flex-col gap-4">
                <header className="flex flex-col gap-1.5 border-b border-(--sp-hairline) pb-3">
                  <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">{title}</h1>
                  <p className="text-xs leading-relaxed text-(--sp-ink-2)">{description}</p>
                  {!seriesMode ? (
                    <ScannedDemoLine
                      fileName={fileName}
                      match={match}
                      library={libraryShown}
                      withScore={faceitShown !== null}
                    />
                  ) : null}
                  {!seriesMode ? <p className="text-xs text-(--sp-ink-3)">{PICK_SHARED_NOTE[format]}</p> : null}
                  {seriesMode ? <p className="text-xs text-(--sp-ink-3)">{SERIES_NOTE}</p> : null}
                </header>
                {pickerInspector}
              </div>
            }
            inspectorFooter={pickerFooter}
          />
        )}
      />
    );
  }

  let stageContent: ReactNode;
  if (seriesMode && stage === 'scanning') {
    stageContent = <ScanRowList rows={scanRows} />;
  } else if (seriesMode && stage === 'parsing') {
    stageContent = (
      <div className="flex flex-col gap-3">
        <ParseRowList rows={parseRows} />
        {error ? <ErrorBanner message={error} /> : null}
      </div>
    );
  } else if (stage === 'scanning') {
    stageContent = (
      <SingleDemoProgress
        format={format}
        label={resuming ? 'Cargando jugadores…' : 'Buscando jugadores…'}
        fileName={fileName}
        upload={upload}
      />
    );
  } else if (stage === 'parsing') {
    stageContent = (
      <SingleDemoProgress format={format} label="Extrayendo las rondas y jugadas de la partida…" fileName={fileName} />
    );
  } else {
    stageContent = <SingleDemoProgress format={format} label="Cargando la tabla de la partida…" fileName={fileName} />;
  }

  return (
    <WorkspaceSplitLayout
      stepper={stepper}
      stage={
        <div className="flex flex-col gap-4">
          {warningBanner}
          {stageContent}
        </div>
      }
      inspector={
        <div className="flex flex-col gap-2">
          <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">{title}</h1>
          <p className="text-[13px] leading-relaxed text-(--sp-ink-2)">{description}</p>
        </div>
      }
      inspectorFooter={
        seriesMode && stage === 'parsing' && error ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" size="sm" onClick={() => reset(null)}>
              Volver a cargar demos
            </Button>
            {seriesId ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => router.push(seriesHref(seriesId, format))}>
                Ver estado de la serie
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={leave}>
              <ChevronLeft aria-hidden />
              Cancelar
            </Button>
          </div>
        )
      }
    />
  );
}

function resumeEmptyState(
  failure: Exclude<ResumeFailure, null>,
): { icon: typeof SearchX; title: string; description: string } {
  if (failure === 'offline') return { icon: Unplug, ...fullDemoEmptyState(failure) };
  if (failure === 'error') return { icon: AlertTriangle, ...fullDemoEmptyState(failure) };
  return { icon: SearchX, ...PRODUCE_MATCH_MISSING };
}
