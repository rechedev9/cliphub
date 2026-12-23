'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { UploadProgress } from '@/lib/api/upload';
import { uploadProgress } from '@/lib/api/upload';
import { flowHref, streamEditorHref, type ProduceFormat } from '@/lib/clips/routes';
import { DEMO_EMPTY_ROSTER_HINT, demoScanError } from '@/lib/demo-parse-flow';
import { BRAND_NAME } from '@/lib/product-name';
import { streamImportErrorMessage } from '@/lib/streams/import';
import { toStudioApiError } from '@/lib/studio-query/api-error';
import { useScanDemoMutation } from '@/lib/studio-query/use-demos';
import { useImportShareCodeMutation } from '@/lib/studio-query/use-settings';
import { useCreateStreamFromFileMutation, useCreateStreamFromUrlMutation } from '@/lib/studio-query/use-streams';
import { expandDemoUploads } from '@/lib/upload/expand-archives';
import { ActiveJobsBand } from './active-jobs-band';
import { AutopilotMatchesBand } from './autopilot-matches-band';
import { CreationDoors, MatchDoors } from './creation-doors';
import {
  classifyEntryFiles,
  detectDragPayloadKind,
  resolvePortalDropTarget,
  type DragPayloadKind,
  type DropZoneTarget,
} from './entry-classifier';
import { RecentItemsBand } from './recent-items-band';
import { UniversalEntryBar, type PendingMatch } from './universal-entry-bar';
import './inicio-spatial.css';

type EntryErrorState = {
  readonly message: string;
  readonly needsSteamSettings?: boolean;
};

export function InicioWorkbench(): ReactElement {
  const router = useRouter();
  const scanDemoMutation = useScanDemoMutation();
  const importShareCodeMutation = useImportShareCodeMutation();
  const createStreamUrlMutation = useCreateStreamFromUrlMutation();
  const createStreamFileMutation = useCreateStreamFromFileMutation();

  const [dragPayloadKind, setDragPayloadKind] = useState<DragPayloadKind | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadProgress | null>(null);
  const [error, setError] = useState<EntryErrorState | null>(null);
  const [pendingMatch, setPendingMatch] = useState<PendingMatch | null>(null);

  const questionRef = useRef<HTMLHeadingElement>(null);
  const askingAboutMatch = pendingMatch !== null;
  const askedAboutMatchRef = useRef(false);

  useEffect(() => {
    if (askedAboutMatchRef.current === askingAboutMatch) return;
    askedAboutMatchRef.current = askingAboutMatch;
    if (error === null) questionRef.current?.focus();
  }, [askingAboutMatch, error]);

  const dragDepthRef = useRef(0);
  const selectedFormatRef = useRef<ProduceFormat | null>(null);
  const scanGenerationRef = useRef(0);

  useEffect(() => {
    const resetDrag = (): void => {
      dragDepthRef.current = 0;
      setDragPayloadKind(null);
    };

    const onDragEnter = (event: DragEvent): void => {
      const types = Array.from(event.dataTransfer?.types ?? []);
      const items = event.dataTransfer?.items
        ? Array.from(event.dataTransfer.items).map((item) => ({ kind: item.kind, type: item.type }))
        : undefined;
      const detected = detectDragPayloadKind(types, items);
      if (detected === null) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragPayloadKind(detected);
    };

    const onDragOver = (event: DragEvent): void => {
      const types = Array.from(event.dataTransfer?.types ?? []);
      if (types.includes('Files')) {
        event.preventDefault();
      }
    };

    const onDragLeave = (): void => {
      if (dragDepthRef.current === 0) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setDragPayloadKind(null);
      }
    };

    const onDrop = (event: DragEvent): void => {
      const types = Array.from(event.dataTransfer?.types ?? []);
      if (types.includes('Files')) {
        event.preventDefault();
      }
      resetDrag();
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', resetDrag);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', resetDrag);
    };
  }, []);

  const busy =
    busyLabel !== null ||
    importShareCodeMutation.isPending ||
    createStreamUrlMutation.isPending ||
    createStreamFileMutation.isPending;

  const runDemoScan = useCallback(
    async (files: File[], targetFormat: ProduceFormat | null): Promise<void> => {
      setError(null);
      setPendingMatch(null);
      setBusyLabel(`Extrayendo ${files[0]?.name ?? 'demo'}…`);
      const expanded = await expandDemoUploads(files).catch(() => ({
        ok: false as const,
        error: 'No se pudo leer el archivo. Comprueba que la descarga esté completa.',
      }));
      if (!expanded.ok) {
        setBusyLabel(null);
        setError({ message: expanded.error });
        return;
      }
      if (expanded.files.length > 1) {
        setBusyLabel(null);
        setError({
          message: `Ese lote tiene ${expanded.files.length} demos. Abre Short o Demo completa para cargar una serie BO3/BO5.`,
        });
        return;
      }

      const [demoFile] = expanded.files;
      if (demoFile === undefined) {
        setBusyLabel(null);
        setError({ message: 'No se encontró ninguna demo .dem válida.' });
        return;
      }

      const generation = scanGenerationRef.current + 1;
      scanGenerationRef.current = generation;
      selectedFormatRef.current = targetFormat;
      setUpload(uploadProgress(0, demoFile.size));
      setBusyLabel(
        targetFormat === null
          ? `Escaneando ${demoFile.name}…`
          : `Escaneando ${demoFile.name} para ${targetFormat === 'short' ? 'Short' : 'Demo completa'}…`,
      );
      setPendingMatch({
        source: 'demo',
        fileName: demoFile.name,
        status: 'scanning',
        jobId: null,
        map: null,
        selectedFormat: targetFormat,
      });

      try {
        const scan = await scanDemoMutation.mutateAsync({
          file: demoFile,
          opts: { onUploadProgress: setUpload },
        });
        if (scanGenerationRef.current !== generation) return;
        setUpload(null);
        setBusyLabel(null);

        if (scan.players.length === 0) {
          setPendingMatch(null);
          setError({ message: DEMO_EMPTY_ROSTER_HINT });
          return;
        }

        const chosen = selectedFormatRef.current;
        if (chosen !== null) {
          router.push(flowHref(chosen, { job: scan.jobId }));
          return;
        }

        setPendingMatch({
          source: 'demo',
          fileName: demoFile.name,
          status: 'ready',
          jobId: scan.jobId,
          map: scan.match?.map ?? null,
          selectedFormat: null,
        });
      } catch (err) {
        if (scanGenerationRef.current !== generation) return;
        setUpload(null);
        setBusyLabel(null);
        setPendingMatch(null);
        setError({ message: demoScanError(err, demoFile.size) });
      }
    },
    [router, scanDemoMutation],
  );

  const runStreamFileImport = useCallback(
    async (file: File): Promise<void> => {
      setError(null);
      setPendingMatch(null);
      setUpload(uploadProgress(0, file.size));
      setBusyLabel(`Subiendo ${file.name}…`);
      try {
        const job = await createStreamFileMutation.mutateAsync({
          file,
          input: { onUploadProgress: setUpload },
        });
        router.push(streamEditorHref(job.id));
      } catch (err) {
        setUpload(null);
        setBusyLabel(null);
        setError({ message: streamImportErrorMessage(err, 'file') });
      }
    },
    [createStreamFileMutation, router],
  );

  const handleFilesForTarget = useCallback(
    (target: DropZoneTarget, files: File[]): void => {
      dragDepthRef.current = 0;
      setDragPayloadKind(null);
      if (busy) return;
      const classification = classifyEntryFiles(files);
      const resolution = resolvePortalDropTarget(target, classification);
      if (!resolution.accepted) {
        setError({ message: resolution.message });
        return;
      }
      if (resolution.action === 'import-stream-file') {
        void runStreamFileImport(files[0]);
        return;
      }
      if (resolution.action === 'scan-demo') {
        void runDemoScan(files, resolution.format);
        return;
      }
      void runDemoScan(files, null);
    },
    [busy, runDemoScan, runStreamFileImport],
  );

  const handleSubmitStreamUrl = useCallback(
    async (sourceUrl: string, sourceKind: 'clip' | 'vod' | undefined): Promise<void> => {
      setError(null);
      setPendingMatch(null);
      setBusyLabel('Creando proyecto de stream…');
      try {
        const job = await createStreamUrlMutation.mutateAsync({ sourceUrl, sourceKind });
        router.push(streamEditorHref(job.id));
      } catch (err) {
        setBusyLabel(null);
        setError({ message: streamImportErrorMessage(err, 'url') });
      }
    },
    [createStreamUrlMutation, router],
  );

  const handleSubmitShareCode = useCallback(
    async (code: string, format: ProduceFormat): Promise<void> => {
      setError(null);
      setPendingMatch(null);
      setBusyLabel('Importando partida desde Steam…');
      try {
        const result = await importShareCodeMutation.mutateAsync({ code });
        if (result.kind === 'queued') {
          router.push(result.id !== '' ? flowHref(format, { job: result.id }) : flowHref(format));
          return;
        }
        setBusyLabel(null);
        if (result.kind === 'needCredentials') {
          setError({
            message: 'Esta partida necesita credenciales de Steam Guard. Configura tu cuenta en Ajustes o impórtala desde Short.',
            needsSteamSettings: true,
          });
          return;
        }
        if (result.kind === 'offline') {
          setError({ message: `El servicio local de ${BRAND_NAME} no está disponible.` });
          return;
        }
        setError({ message: result.message });
      } catch (err) {
        setBusyLabel(null);
        setError({
          message: toStudioApiError(err, { lead: 'No se pudo importar el código de partida.' }).message,
        });
      }
    },
    [importShareCodeMutation, router],
  );

  const handleSelectFormat = useCallback(
    (format: ProduceFormat): void => {
      if (pendingMatch === null) return;
      if (pendingMatch.source === 'share-code') {
        void handleSubmitShareCode(pendingMatch.code, format);
        return;
      }
      selectedFormatRef.current = format;
      setPendingMatch({ ...pendingMatch, selectedFormat: format });
      if (pendingMatch.jobId !== null) router.push(flowHref(format, { job: pendingMatch.jobId }));
    },
    [handleSubmitShareCode, pendingMatch, router],
  );

  const handleCancelPendingMatch = useCallback((): void => {
    scanGenerationRef.current += 1;
    selectedFormatRef.current = null;
    setPendingMatch(null);
    setBusyLabel(null);
    setUpload(null);
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <h1
          ref={questionRef}
          tabIndex={-1}
          className="text-[22px] leading-[1.2] font-semibold tracking-[-0.02em] text-(--sp-ink-1) outline-none"
        >
          {askingAboutMatch ? '¿Qué hago con esta partida?' : '¿Qué quieres crear?'}
        </h1>

        {askingAboutMatch ? (
          <MatchDoors
            selected={pendingMatch.source === 'demo' ? pendingMatch.selectedFormat : null}
            onSelect={handleSelectFormat}
            dragPayloadKind={dragPayloadKind}
            busy={busy}
            onDropFiles={handleFilesForTarget}
          />
        ) : (
          <CreationDoors dragPayloadKind={dragPayloadKind} busy={busy} onDropFiles={handleFilesForTarget} />
        )}

        <UniversalEntryBar
          dragPayloadKind={dragPayloadKind}
          busy={busy}
          busyLabel={busyLabel}
          upload={upload}
          error={error}
          pendingMatch={pendingMatch}
          onClearError={() => setError(null)}
          onFiles={(files) => handleFilesForTarget('bar', files)}
          onSubmitStreamUrl={(url, sourceKind) => void handleSubmitStreamUrl(url, sourceKind)}
          onSubmitShareCode={(code) => setPendingMatch({ source: 'share-code', code })}
          onSubmitFaceit={(href) => router.push(href)}
          onCancelPendingMatch={handleCancelPendingMatch}
        />
      </div>

      <AutopilotMatchesBand />

      <ActiveJobsBand />

      <RecentItemsBand />
    </div>
  );
}
