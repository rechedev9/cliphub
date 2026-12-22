'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactElement } from 'react';
import { AlertTriangle, ArrowRight, FileUp, Loader2 } from 'lucide-react';
import type { ProduceFormat } from '@/lib/clips/routes';
import { formatUploadBytes, type UploadProgress } from '@/lib/api/upload';
import { prettyMapName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ds/badge';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { ProgressBar } from '@/components/ds/progress-bar';
import { Surface } from '@/components/ds/surface';
import { classifyEntryInput, type DragPayloadKind } from './entry-classifier';

export type PendingMatch =
  | {
      readonly source: 'demo';
      readonly fileName: string;
      readonly status: 'scanning' | 'ready';
      readonly jobId: string | null;
      readonly map: string | null;
      readonly selectedFormat: ProduceFormat | null;
    }
  | { readonly source: 'share-code'; readonly code: string };

export type UniversalEntryBarProps = {
  readonly dragPayloadKind: DragPayloadKind | null;
  readonly busy: boolean;
  readonly busyLabel: string | null;
  readonly upload: UploadProgress | null;
  readonly error: { readonly message: string; readonly needsSteamSettings?: boolean } | null;
  readonly pendingMatch: PendingMatch | null;
  readonly onClearError: () => void;
  readonly onFiles: (files: File[]) => void;
  readonly onSubmitStreamUrl: (url: string, sourceKind: 'clip' | 'vod' | undefined) => void;
  readonly onSubmitShareCode: (code: string) => void;
  readonly onSubmitFaceit: (href: string) => void;
  readonly onCancelPendingMatch: () => void;
};

export function UniversalEntryBar({
  dragPayloadKind,
  busy,
  busyLabel,
  upload,
  error,
  pendingMatch,
  onClearError,
  onFiles,
  onSubmitStreamUrl,
  onSubmitShareCode,
  onSubmitFaceit,
  onCancelPendingMatch,
}: UniversalEntryBarProps): ReactElement {
  const inputId = useId();
  const textInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [barHovered, setBarHovered] = useState(false);

  useEffect(() => {
    if (error !== null) textInputRef.current?.focus();
  }, [error]);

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
      onSubmitShareCode(classified.code);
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
    <section aria-label="Suelta un archivo o pega un enlace" className="flex flex-col gap-2.5">
      <Surface
        level="z2"
        rim
        data-dragging={barHovered ? 'true' : undefined}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={cn(
          'flex flex-col gap-3 border-dashed p-4 transition-[border-color,background-color] duration-150',
          barHovered
            ? 'border-(--sp-brand-pulse)/70 bg-(--sp-surface-elevated)'
            : 'border-(--sp-hairline-strong)',
          dragPayloadKind !== null && !barHovered && 'bg-(--sp-surface-elevated)',
        )}
      >
        <form
          onSubmit={handleSubmit}
          className={cn('flex-col gap-2.5 md:flex-row md:items-center', pendingMatch === null ? 'flex' : 'hidden')}
        >
          <div className="relative flex min-w-0 flex-1 items-center gap-2">
            <label htmlFor={inputId} className="sr-only">
              Pega un enlace de stream, código CSGO- o elige un archivo .dem o .mp4
            </label>
            <Input
              ref={textInputRef}
              id={inputId}
              value={value}
              disabled={busy}
              onChange={(event) => {
                setValue(event.target.value);
                if (validationError !== null) setValidationError(null);
                if (error !== null) onClearError();
              }}
              placeholder="Suelta aquí una demo o un vídeo, o pega un enlace"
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

        {busy && pendingMatch === null ? (
          <div className="flex flex-col gap-2" role="status">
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

        {pendingMatch !== null ? (
          <PendingMatchStatus match={pendingMatch} uploadPct={uploadPct} onCancel={onCancelPendingMatch} />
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

function PendingMatchStatus({
  match,
  uploadPct,
  onCancel,
}: {
  readonly match: PendingMatch;
  readonly uploadPct: number | null;
  readonly onCancel: () => void;
}): ReactElement {
  const scanning = match.source === 'demo' && match.status === 'scanning';
  let title = 'Código de partida';
  if (match.source === 'demo') {
    title = scanning
      ? `Escaneando ${match.fileName}…`
      : `Demo lista${match.map ? ` · ${prettyMapName(match.map)}` : ''}`;
  }
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <div role="status" className="flex min-w-0 items-center gap-2 text-[13px]">
          {scanning ? (
            <Loader2 aria-hidden className="size-3.5 shrink-0 animate-spin text-(--sp-brand-pulse)" />
          ) : null}
          <span className="truncate font-semibold text-(--sp-ink-1)">{title}</span>
          {match.source === 'share-code' ? (
            <span className="truncate font-mono text-xs text-(--sp-ink-2)">{match.code}</span>
          ) : null}
          {scanning && match.selectedFormat !== null ? (
            <span className="truncate text-(--sp-ink-2)">
              {`Entrando a ${match.selectedFormat === 'short' ? 'Short' : 'Demo completa'} en cuanto termine el escaneo…`}
            </span>
          ) : null}
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
      {scanning ? (
        <ProgressBar size="xs" tone="brand" indeterminate={uploadPct === null} value={uploadPct ?? 0} label={title} />
      ) : null}
    </div>
  );
}
