'use client';

import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type ReactElement, type ReactNode } from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';

export type DropzoneProps = {
  onFiles: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  error?: string | null;
  title?: string;
  description?: string;
  actions?: ReactNode;
  variant?: 'hero' | 'compact';
  inputAriaLabel?: string;
  className?: string;
};

export function Dropzone({
  onFiles,
  accept = '.dem,.zst,.rar,.zip',
  multiple = true,
  disabled = false,
  busy = false,
  busyLabel = 'Procesando archivo…',
  error = null,
  title = 'Arrastra un archivo o haz clic para elegir',
  description = '.dem, .dem.zst, .zip o .rar',
  actions,
  variant = 'hero',
  inputAriaLabel = 'Elegir archivos',
  className,
}: DropzoneProps): ReactElement {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const locked = disabled || busy;

  const resetDrag = useCallback(() => {
    dragDepth.current = 0;
    setDragging(false);
  }, []);

  useEffect(() => {
    if (locked) resetDrag();
  }, [locked, resetDrag]);

  useEffect(() => {
    window.addEventListener('drop', resetDrag);
    window.addEventListener('dragend', resetDrag);
    return () => {
      window.removeEventListener('drop', resetDrag);
      window.removeEventListener('dragend', resetDrag);
    };
  }, [resetDrag]);

  const emitFiles = useCallback(
    (fileList: FileList | null | undefined) => {
      if (locked || !fileList) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;
      onFiles(files);
    },
    [locked, onFiles],
  );

  const onDragEnter = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    if (locked) return;
    dragDepth.current += 1;
    setDragging(true);
  };

  const onDragOver = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
  };

  const onDragLeave = (): void => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };

  const onDrop = (event: DragEvent<HTMLElement>): void => {
    event.preventDefault();
    resetDrag();
    if (!locked) emitFiles(event.dataTransfer.files);
  };

  const compact = variant === 'compact';

  return (
    <div data-slot="ds-dropzone-wrap" className={cn('flex flex-col gap-2.5', className)}>
      <div
        data-slot="ds-dropzone"
        data-variant={variant}
        data-dragging={dragging ? 'true' : undefined}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={cn(
          'relative flex rounded-[var(--sp-radius-card)] border border-dashed transition-[background-color,border-color,box-shadow] duration-150 ease-out',
          compact
            ? 'min-h-20 items-center justify-between gap-4 px-4 py-3.5'
            : 'min-h-52 flex-col items-center justify-center gap-3 px-6 py-8 text-center',
          dragging
            ? 'border-white/50 bg-(--sp-surface-elevated) shadow-(--sp-rim-light)'
            : 'border-(--sp-hairline-strong) bg-(--sp-surface-card) shadow-(--sp-rim-light-subtle) hover:border-white/30 hover:bg-(--sp-surface-elevated)/60',
          locked && 'pointer-events-none opacity-60',
          'has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-white/60',
        )}
      >
        <label
          htmlFor={inputId}
          aria-label={inputAriaLabel}
          className={cn('absolute inset-0 cursor-pointer rounded-[var(--sp-radius-card)]', locked && 'cursor-wait')}
        />
        <input
          id={inputId}
          type="file"
          aria-label={inputAriaLabel}
          accept={accept}
          multiple={multiple}
          disabled={locked}
          className="sr-only"
          onClick={(event) => {
            event.currentTarget.value = '';
          }}
          onChange={(event) => emitFiles(event.target.files)}
        />

        <div className={cn('pointer-events-none relative z-10 flex items-center gap-3', !compact && 'flex-col')}>
          <span
            aria-hidden
            className={cn(
              'grid shrink-0 place-items-center rounded-[var(--sp-radius-control)] border border-(--sp-hairline-strong) bg-(--sp-surface-elevated) text-(--sp-ink-1)',
              compact ? 'size-9' : 'size-11',
            )}
          >
            <Upload className={compact ? 'size-4' : 'size-5'} />
          </span>
          <div className={cn('min-w-0', !compact && 'max-w-md space-y-1')}>
            <p className="text-[14px] font-semibold text-(--sp-ink-1)">{busy ? busyLabel : title}</p>
            <p className="text-xs text-(--sp-ink-2)">{description}</p>
          </div>
        </div>

        {actions ? (
          <div className="relative z-20 flex shrink-0 flex-wrap items-center justify-center gap-2">{actions}</div>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-[var(--sp-radius-control)] border border-(--sp-danger)/45 bg-(--sp-danger)/10 px-3 py-2 text-xs text-(--sp-danger)"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
