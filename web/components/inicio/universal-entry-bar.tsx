'use client';

import Link from 'next/link';
import { useId, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactElement } from 'react';
import { AlertTriangle, ArrowRight, FileUp, Loader2, X } from 'lucide-react';
import type { ProduceFormat } from '@/lib/clips/routes';
import { formatUploadBytes, type UploadProgress } from '@/lib/api/upload';
import { prettyMapName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { ProgressBar } from '@/components/ds/progress-bar';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { Surface } from '@/components/ds/surface';
import { classifyEntryInput, type DragPayloadKind } from './entry-classifier';

export type PendingDemoChoice = {
  readonly fileName: string;
  readonly status: 'scanning' | 'ready';
  readonly jobId: string | null;
  readonly map: string | null;
  readonly selectedFormat: ProduceFormat | null;
};

export type UniversalEntryBarProps = {
  readonly dragPayloadKind: DragPayloadKind | null;
  readonly busy: boolean;
  readonly busyLabel: string | null;
  readonly upload: UploadProgress | null;
  readonly error: { readonly message: string; readonly needsSteamSettings?: boolean } | null;
  readonly pendingDemo: PendingDemoChoice | null;
  readonly onClearError: () => void;
  readonly onFiles: (files: File[]) => void;
  readonly onSubmitStreamUrl: (url: string, sourceKind: 'clip' | 'vod' | undefined) => void;
  readonly onSubmitShareCode: (code: string, format: ProduceFormat) => void;
  readonly onSubmitFaceit: (href: string) => void;
  readonly onSelectDemoFormat: (format: ProduceFormat) => void;
  readonly onCancelPendingDemo: () => void;
};

const FORMAT_OPTIONS = [
  { value: 'short', label: 'Short 9:16' },
  { value: 'full', label: 'Demo completa 16:9' },
] as const;

export function UniversalEntryBar({
  dragPayloadKind,
  busy,
  busyLabel,
  upload,
  error,
  pendingDemo,
  onClearError,
  onFiles,
  onSubmitStreamUrl,
  onSubmitShareCode,
  onSubmitFaceit,
  onSelectDemoFormat,
  onCancelPendingDemo,
}: UniversalEntryBarProps): ReactElement {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [shareFormat, setShareFormat] = useState<ProduceFormat>('short');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [barHovered, setBarHovered] = useState(false);

  const classified = useMemo(() => classifyEntryInput(value), [value]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy) return;
    setValidationError(null);
    onClearError();

    if (classified.kind === 'empty') {
      fileInputRef.current?.click();
      return;
    }
    if (classified.kind === 'invalid') {
      setValidationError(classified.message);
      return;
    }
    if (classified.kind === 'stream-url') {
      onSubmitStreamUrl(classified.url, classified.sourceKind);
      return;
    }
    if (classified.kind === 'share-code') {
      onSubmitShareCode(classified.code, shareFormat);
      return;
    }
    onSubmitFaceit(classified.targetHref);
  };

  const onDragEnter = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    if (!busy) setBarHovered(true);
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setBarHovered(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    setBarHovered(false);
    if (busy) return;
    setValidationError(null);
    onClearError();
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) {
      onFiles(files);
    }
  };

  let submitLabel = 'Elegir archivo';
  if (classified.kind === 'stream-url') submitLabel = 'Importar stream';
  else if (classified.kind === 'share-code') submitLabel = 'Importar partida';
  else if (classified.kind === 'faceit-url') submitLabel = 'Abrir FACEIT';
  else if (classified.kind === 'invalid') submitLabel = 'Continuar';

  const activeError = error?.message ?? validationError;
  const uploadPct = upload ? upload.percent : null;

  return (
    <section aria-label="Entrada universal" className="flex flex-col gap-2.5">
      <Surface
        level="z2"
        rim
        data-dragging={barHovered ? 'true' : undefined}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={cn(
          'flex flex-col gap-3 p-3.5 transition-[border-color,background-color] duration-150',
          barHovered
            ? 'border-(--sp-brand-pulse)/70 bg-(--sp-surface-elevated)'
            : dragPayloadKind !== null && 'border-(--sp-hairline-strong)',
        )}
      >
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-2.5 md:flex-row md:items-center"
        >
          <div className="relative flex min-w-0 flex-1 items-center gap-2">
            <label htmlFor={inputId} className="sr-only">
              Pega un enlace de stream, código CSGO- o elige un archivo .dem o .mp4
            </label>
            <Input
              id={inputId}
              value={value}
              disabled={busy}
              onChange={(event) => {
                setValue(event.target.value);
                if (validationError !== null) setValidationError(null);
                if (error !== null) onClearError();
              }}
              placeholder="Pega un enlace de Twitch, YouTube o Kick, un código CSGO- o suelta una demo .dem"
              autoComplete="off"
              spellCheck={false}
              className="h-9 bg-(--sp-canvas) pr-28 text-[13px]"
            />

            {classified.kind === 'stream-url' ? (
              <Badge tone="neutral" className="pointer-events-none absolute right-2.5 max-w-24 truncate">
                {classified.providerLabel}
                {classified.sourceKind === 'clip' ? ' · Clip' : null}
                {classified.sourceKind === 'vod' ? ' · VOD' : null}
              </Badge>
            ) : null}
            {classified.kind === 'share-code' ? (
              <Badge tone="neutral" mono className="pointer-events-none absolute right-2.5">
                CSGO
              </Badge>
            ) : null}
            {classified.kind === 'faceit-url' ? (
              <Badge tone="neutral" className="pointer-events-none absolute right-2.5">
                FACEIT
              </Badge>
            ) : null}
          </div>

          {classified.kind === 'share-code' ? (
            <SegmentedControl
              aria-label="Formato para el código de partida"
              size="sm"
              value={shareFormat}
              onValueChange={setShareFormat}
              options={FORMAT_OPTIONS}
            />
          ) : null}

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              aria-hidden="true"
              tabIndex={-1}
              accept=".dem,.dem.zst,.zip,.rar,.mp4,.mov,.mkv,.webm"
              multiple
              disabled={busy}
              className="sr-only"
              onClick={(event) => {
                event.currentTarget.value = '';
              }}
              onChange={(event) => {
                const files = event.target.files ? Array.from(event.target.files) : [];
                if (files.length > 0) {
                  setValidationError(null);
                  onClearError();
                  onFiles(files);
                }
              }}
            />

            <Button
              type="button"
              variant={classified.kind === 'empty' ? 'primary' : 'secondary'}
              size="md"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp aria-hidden className="size-4" />
              Elegir archivo
            </Button>

            {classified.kind !== 'empty' ? (
              <Button type="submit" variant="primary" size="md" loading={busy} loadingText="Procesando…">
                {submitLabel}
                <ArrowRight aria-hidden className="size-4" />
              </Button>
            ) : null}
          </div>
        </form>

        {busy && pendingDemo === null ? (
          <div className="flex flex-col gap-2 border-t border-(--sp-hairline) pt-2.5" role="status">
            <div className="flex items-center justify-between gap-2 text-xs text-(--sp-ink-2)">
              <span className="inline-flex items-center gap-2">
                <Loader2 aria-hidden className="size-3.5 animate-spin text-(--sp-brand-pulse)" />
                <span>{busyLabel ?? 'Preparando archivo…'}</span>
              </span>
              {upload !== null ? (
                <span className="font-mono text-(--sp-ink-3) tabular-nums">
                  {upload.percent} % · {formatUploadBytes(upload)}
                </span>
              ) : null}
            </div>
            <ProgressBar
              size="xs"
              tone="brand"
              indeterminate={uploadPct === null}
              value={uploadPct ?? 0}
              label={busyLabel ?? 'Progreso'}
            />
          </div>
        ) : null}

        {pendingDemo !== null ? (
          <div
            className="flex flex-col gap-2.5 border-t border-(--sp-hairline) pt-3"
            role="status"
            aria-live="polite"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  {pendingDemo.status === 'scanning' ? (
                    <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin text-(--sp-brand-pulse)" />
                  ) : null}
                  <p className="truncate text-[13px] font-semibold text-(--sp-ink-1)">
                    {pendingDemo.status === 'scanning'
                      ? `Escaneando ${pendingDemo.fileName}…`
                      : `Demo lista${pendingDemo.map ? ` · ${prettyMapName(pendingDemo.map)}` : ''}`}
                  </p>
                </div>
                <p className="text-xs text-(--sp-ink-2)">
                  {pendingDemo.selectedFormat === null
                    ? 'Elige en qué formato quieres prepararla.'
                    : `Entrando a ${pendingDemo.selectedFormat === 'short' ? 'Short' : 'Demo completa'} en cuanto termine el escaneo…`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={pendingDemo.selectedFormat === 'short' ? 'primary' : 'secondary'}
                  onClick={() => onSelectDemoFormat('short')}
                >
                  Short · 9:16
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={pendingDemo.selectedFormat === 'full' ? 'primary' : 'secondary'}
                  onClick={() => onSelectDemoFormat('full')}
                >
                  Demo completa · 16:9
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Cerrar selector de formato"
                  onClick={onCancelPendingDemo}
                >
                  <X aria-hidden className="size-3.5" />
                </Button>
              </div>
            </div>

            {pendingDemo.status === 'scanning' ? (
              <ProgressBar
                size="xs"
                tone="brand"
                indeterminate={uploadPct === null}
                value={uploadPct ?? 0}
                label={`Escaneando ${pendingDemo.fileName}`}
              />
            ) : null}
          </div>
        ) : null}
      </Surface>

      {activeError !== null ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3.5 py-2.5 text-xs text-(--sp-danger)"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle aria-hidden className="size-3.5 shrink-0" />
            <span>{activeError}</span>
          </span>
          {error?.needsSteamSettings ? (
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="secondary">
                <Link href="/settings">Abrir Ajustes</Link>
              </Button>
              <Button asChild size="sm" variant="secondary">
                <Link href="/shorts">Ir a Short</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
