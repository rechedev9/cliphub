'use client';

import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { AlertTriangle, ArrowUp, FileUp } from 'lucide-react';
import { MAX_DEMO_FILES } from '@/lib/upload/demo-names';
import { expandDemoUploads } from '@/lib/upload/expand-archives';
import { cn } from '@/lib/utils';
import { dsButtonVariants } from '@/components/ds/button';

export type DropzoneTone = 'short' | 'full' | 'stream' | 'summary';

export type DemoDropzoneProps = {
  onFiles: (files: File[]) => void;
  compact?: boolean;
  disabled?: boolean;
  minHeightClass?: string;
  tile?: DropzoneTile;
};

export type DropzoneTile = {
  tone: DropzoneTone;
  title: string;
  strong?: boolean;
  actions?: ReactNode;
};

const DROPZONE_TITLE = 'Arrastra tu demo o elige un archivo';

export function DemoDropzone({
  onFiles,
  compact = false,
  disabled = false,
  minHeightClass = 'min-h-[220px]',
  tile,
}: DemoDropzoneProps): ReactNode {
  const inputId = useId();
  const [interactive, setInteractive] = useState(false);
  useEffect(() => setInteractive(true), []);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = !interactive || extracting || disabled;

  const resetDrag = useCallback(() => {
    dragDepth.current = 0;
    setDragging(false);
  }, []);

  useEffect(() => {
    if (busy) resetDrag();
  }, [busy, resetDrag]);

  useEffect(() => {
    window.addEventListener('drop', resetDrag);
    window.addEventListener('dragend', resetDrag);
    return () => {
      window.removeEventListener('drop', resetDrag);
      window.removeEventListener('dragend', resetDrag);
    };
  }, [resetDrag]);

  const accept = useCallback(
    (fileList: FileList | null | undefined) => {
      const files = fileList ? Array.from(fileList) : [];
      if (files.length === 0 || busy) return;
      setError(null);
      setExtracting(true);
      void expandDemoUploads(files)
        .then((result) => {
          if (!result.ok) {
            setError(result.error);
            return;
          }
          onFiles(result.files);
        })
        .catch(() => setError('No se pudo leer el archivo. Comprueba que la descarga esté completa y vuelve a elegirlo.'))
        .finally(() => setExtracting(false));
    },
    [busy, onFiles],
  );

  const dropHandlers = {
    onDragEnter: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      if (busy) return;
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => e.preventDefault(),
    onDragLeave: () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      resetDrag();
      if (!busy) accept(e.dataTransfer.files);
    },
  };

  const fileInput = (
    <input
      id={inputId}
      type="file"
      aria-label="Elegir demos de CS2"
      multiple
      accept=".dem,.zst,.rar,.zip"
      disabled={busy}
      className="sr-only"
      onClick={(e) => {
        e.currentTarget.value = '';
      }}
      onChange={(e) => accept(e.target.files)}
    />
  );

  const errorLine = error ? (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
    >
      <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <span>{error}</span>
    </p>
  ) : null;

  if (tile) {
    return (
      <div className="flex flex-col gap-2.5">
        <div
          data-slot="dropzone"
          data-dragging={dragging ? 'true' : undefined}
          data-layout="full"
          {...dropHandlers}
          aria-busy={busy || undefined}
          className={cn(
            'group relative flex flex-1 flex-col items-center justify-center gap-3 rounded-[var(--sp-radius-card)] border border-dashed p-5 text-center',
            'transition-[background-color,border-color,box-shadow] duration-150 ease-out',
            minHeightClass,
            busy && 'cursor-wait',
            'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-white/60',
            dragging
              ? 'border-white/50 bg-(--sp-surface-elevated) shadow-(--sp-rim-light)'
              : 'border-(--sp-hairline-strong) bg-(--sp-surface-card) shadow-(--sp-rim-light-subtle) hover:border-white/30 hover:bg-(--sp-surface-elevated)/60',
          )}
        >
          <label
            htmlFor={inputId}
            aria-hidden
            className={cn('absolute inset-0 cursor-pointer rounded-[var(--sp-radius-card)]', busy && 'pointer-events-none cursor-wait')}
          />
          <span
            aria-hidden
            className={cn(
              'grid shrink-0 place-items-center rounded-[var(--sp-radius-card)] border border-(--sp-hairline-strong) bg-surface-0 text-fg-2',
              tile.strong ? 'size-12' : 'size-10',
            )}
          >
            <FileUp className={tile.strong ? 'size-5' : 'size-4'} strokeWidth={1.75} />
          </span>
          <span className="max-w-xs text-[14px] font-semibold text-(--sp-ink-1)">
            {extracting ? 'Extrayendo archivo…' : tile.title}
          </span>
          <span className="text-xs text-(--sp-ink-2)">
            .dem, .dem.zst, .zip o .rar · hasta {MAX_DEMO_FILES} demos
            {tile.strong ? '. Se analiza en este PC.' : ''}
          </span>
          {extracting && tile.actions === undefined ? null : (
            <span className="pointer-events-none mt-1 flex flex-wrap justify-center gap-2">
              {extracting ? null : (
                <span className={dsButtonVariants({ variant: tile.strong ? 'primary' : 'secondary', size: 'sm' })}>
                  Elegir archivo
                </span>
              )}
              {tile.actions ? (
                <span className="pointer-events-auto relative z-10 flex flex-wrap justify-center gap-2">
                  {tile.actions}
                </span>
              ) : null}
            </span>
          )}
          {fileInput}
        </div>
        {errorLine}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <label
        htmlFor={inputId}
        data-slot="dropzone"
        data-dragging={dragging ? 'true' : undefined}
        data-layout={compact ? 'compact' : 'full'}
        {...dropHandlers}
        aria-busy={busy || undefined}
        aria-disabled={busy || undefined}
        className={cn(
          'group flex cursor-pointer items-center justify-center rounded-[var(--sp-radius-card)] border border-dashed text-center',
          'transition-[background-color,border-color,box-shadow] duration-150 ease-out',
          compact ? 'min-h-20 gap-3.5 px-4 py-3.5' : cn('flex-col gap-3 px-6 py-7', minHeightClass),
          busy && 'pointer-events-none cursor-wait',
          'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-white/60',
          dragging
            ? 'border-white/50 bg-(--sp-surface-elevated) shadow-(--sp-rim-light)'
            : 'border-(--sp-hairline-strong) bg-(--sp-surface-card) shadow-(--sp-rim-light-subtle) hover:border-white/30 hover:bg-(--sp-surface-elevated)/60',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'grid shrink-0 place-items-center rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-surface-0 text-fg-2',
            compact ? 'size-9' : 'size-11',
          )}
        >
          <ArrowUp className={compact ? 'size-4' : 'size-5'} strokeWidth={1.75} />
        </span>
        <span className={cn('flex min-w-0 flex-col', compact ? 'items-start gap-0.5 text-left' : 'items-center gap-2')}>
          <span className="text-[14px] font-semibold text-(--sp-ink-1)">
            {extracting ? 'Extrayendo archivo…' : DROPZONE_TITLE}
          </span>
          {!compact && !extracting ? (
            <span className={dsButtonVariants({ variant: 'secondary', size: 'sm' })}>Elegir archivo</span>
          ) : null}
          {compact ? (
            <span className="text-xs text-(--sp-ink-2)">.dem, .zst, .rar o .zip</span>
          ) : (
            <span className="text-xs text-(--sp-ink-2)">
              .dem · .dem.zst · .rar · .zip · hasta {MAX_DEMO_FILES} demos
            </span>
          )}
        </span>
        {fileInput}
      </label>
      {errorLine}
    </div>
  );
}
