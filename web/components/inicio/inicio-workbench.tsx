'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { FolderOpen } from 'lucide-react';
import type { UploadProgress } from '@/lib/api/upload';
import { uploadProgress } from '@/lib/api/upload';
import { flowHref, RESULTS_HREF, streamEditorHref, type ProduceFormat } from '@/lib/clips/routes';
import { DEMO_EMPTY_ROSTER_HINT, demoScanError } from '@/lib/demo-parse-flow';
import { BRAND_NAME } from '@/lib/product-name';
import { streamImportErrorMessage } from '@/lib/streams/import';
import { toStudioApiError } from '@/lib/studio-query/api-error';
import { useScanDemoMutation } from '@/lib/studio-query/use-demos';
import { useImportShareCodeMutation } from '@/lib/studio-query/use-settings';
import { useCreateStreamFromFileMutation, useCreateStreamFromUrlMutation } from '@/lib/studio-query/use-streams';
import { expandDemoUploads } from '@/lib/upload/expand-archives';
import { Button } from '@/components/ds/button';
import { HubLayout } from '@/components/ds/hub-layout';
import { ActiveJobsBand } from './active-jobs-band';
import { AutopilotMatchesBand } from './autopilot-matches-band';
import {
  classifyEntryFiles,
  detectDragPayloadKind,
  resolvePortalDropTarget,
  type DragPayloadKind,
  type DropZoneTarget,
} from './entry-classifier';
import { RecentItemsBand } from './recent-items-band';
import { SpatialFormatDock } from './spatial-format-dock';
import { UniversalEntryBar, type PendingDemoChoice } from './universal-entry-bar';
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
  const [pendingDemo, setPendingDemo] = useState<PendingDemoChoice | null>(null);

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
      setPendingDemo({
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
          setPendingDemo(null);
          setError({ message: DEMO_EMPTY_ROSTER_HINT });
          return;
        }

        const chosen = selectedFormatRef.current;
        if (chosen !== null) {
          setPendingDemo(null);
          router.push(flowHref(chosen, { job: scan.jobId }));
          return;
        }

        setPendingDemo({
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
        setPendingDemo(null);
        setError({ message: demoScanError(err) });
      }
    },
    [router, scanDemoMutation],
  );

  const runStreamFileImport = useCallback(
    async (file: File): Promise<void> => {
      setError(null);
      setPendingDemo(null);
      setUpload(uploadProgress(0, file.size));
      setBusyLabel(`Subiendo ${file.name}…`);
      try {
        const job = await createStreamFileMutation.mutateAsync({
          file,
          input: { sourceKind: 'vod', onUploadProgress: setUpload },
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
    async (sourceUrl: string, sourceKind: 'clip' | 'vod'): Promise<void> => {
      setError(null);
      setPendingDemo(null);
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
      setPendingDemo(null);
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

  const handleSelectDemoFormat = useCallback(
    (format: ProduceFormat): void => {
      if (pendingDemo === null) return;
      if (pendingDemo.status === 'ready' && pendingDemo.jobId !== null) {
        setPendingDemo(null);
        router.push(flowHref(format, { job: pendingDemo.jobId }));
        return;
      }
      selectedFormatRef.current = format;
      setPendingDemo((current) => (current === null ? null : { ...current, selectedFormat: format }));
    },
    [pendingDemo, router],
  );

  const handleCancelPendingDemo = useCallback((): void => {
    scanGenerationRef.current += 1;
    selectedFormatRef.current = null;
    setPendingDemo(null);
    setBusyLabel(null);
    setUpload(null);
  }, []);

  return (
    <HubLayout
      title="Inicio"
      description="Suelta una demo o pega un enlace para abrir tu espacio de trabajo."
      actions={
        <Button asChild variant="secondary" size="sm">
          <Link href={RESULTS_HREF}>
            <FolderOpen aria-hidden className="size-3.5" />
            Mis vídeos
          </Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <UniversalEntryBar
          dragPayloadKind={dragPayloadKind}
          busy={busy}
          busyLabel={busyLabel}
          upload={upload}
          error={error}
          pendingDemo={pendingDemo}
          onClearError={() => setError(null)}
          onFiles={(files) => handleFilesForTarget('bar', files)}
          onSubmitStreamUrl={(url, sourceKind) => void handleSubmitStreamUrl(url, sourceKind)}
          onSubmitShareCode={(code, format) => void handleSubmitShareCode(code, format)}
          onSubmitFaceit={(href) => router.push(href)}
          onSelectDemoFormat={handleSelectDemoFormat}
          onCancelPendingDemo={handleCancelPendingDemo}
        />

        <RecentItemsBand mode="recent" />

        <SpatialFormatDock
          dragPayloadKind={dragPayloadKind}
          busy={busy}
          onDropFiles={(target, files) => handleFilesForTarget(target, files)}
        />

        <ActiveJobsBand />

        <AutopilotMatchesBand />

        <RecentItemsBand mode="onboarding" />

      </div>
    </HubLayout>
  );
}
