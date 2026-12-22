'use client';

import { useRef, type DragEvent, type ReactNode } from 'react';
import { ArrowRight, FileVideo, Link2 } from 'lucide-react';
import { formatUploadBytes, uploadSent, type UploadProgress } from '@/lib/api/upload';
import { Button } from '@/components/ds/button';
import { Input } from '@/components/ds/input';
import { OperationProgress } from '@/components/produce/workspace-status';
import { cn } from '@/lib/utils';

export type StreamImportError = { source: 'url' | 'file'; message: string };

export function StreamSourcePanel({
  sourceUrl,
  submitting,
  upload = null,
  error,
  onSourceUrlChange,
  onSubmitUrl,
  onSubmitFile,
}: {
  sourceUrl: string;
  submitting: boolean;
  upload?: UploadProgress | null;
  error: StreamImportError | null;
  onSourceUrlChange: (value: string) => void;
  onSubmitUrl: () => void;
  onSubmitFile: (file: File) => void;
}): ReactNode {
  const fileInput = useRef<HTMLInputElement>(null);
  const urlError = error?.source === 'url' ? error.message : null;

  const drop = (event: DragEvent<HTMLElement>): void => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file && !submitting) onSubmitFile(file);
  };

  return (
    <section
      aria-labelledby="stream-source-title"
      className="flex min-w-0 flex-col gap-4 pt-4"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDrop={drop}
    >
      <div className="flex flex-col gap-1.5 text-center">
        <h1 id="stream-source-title" className="text-[22px] font-semibold tracking-[-0.02em] text-(--sp-ink-1)">
          Pega el enlace de tu directo
        </h1>
        <p id="stream-source-hint" className="text-[13px] text-(--sp-ink-2)">
          Vale un directo entero o un clip de Twitch, YouTube o Kick.
        </p>
      </div>

      <form
        className="flex min-w-0 flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!submitting && sourceUrl.trim() !== '') onSubmitUrl();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <div className="relative flex items-center">
            <Link2 aria-hidden className="pointer-events-none absolute left-3 size-4 text-(--sp-ink-3)" />
            <Input
              id="stream-url"
              aria-label="Enlace del vídeo"
              placeholder="https://www.twitch.tv/videos/…"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
              value={sourceUrl}
              disabled={submitting}
              aria-invalid={urlError !== null || undefined}
              aria-describedby={urlError !== null ? 'stream-url-error stream-source-hint' : 'stream-source-hint'}
              onChange={(event) => onSourceUrlChange(event.target.value)}
              className={cn('h-11 pl-9 text-sm', urlError !== null && 'border-(--sp-danger)')}
            />
          </div>
          {urlError !== null ? (
            <p id="stream-url-error" role="alert" className="text-xs text-(--sp-danger)">
              {urlError}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={submitting || sourceUrl.trim() === ''}
            loading={submitting && upload === null}
            loadingText="Importando..."
          >
            Buscar jugadas
            <ArrowRight aria-hidden />
          </Button>
          <Button type="button" variant="secondary" size="lg" disabled={submitting} onClick={() => fileInput.current?.click()}>
            <FileVideo aria-hidden />
            Elegir un vídeo del PC
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="video/mp4,.mp4"
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            onClick={(event) => {
              event.currentTarget.value = '';
            }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onSubmitFile(file);
            }}
          />
        </div>
      </form>

      {error?.source === 'file' ? (
        <p role="alert" className="text-center text-xs text-(--sp-danger)">
          {error.message}
        </p>
      ) : null}
      {upload ? <FileUploadProgress upload={upload} /> : null}
    </section>
  );
}

function FileUploadProgress({ upload }: { upload: UploadProgress }): ReactNode {
  if (uploadSent(upload)) {
    return <OperationProgress stage="Importando..." tone="brand" />;
  }
  return <OperationProgress stage="Subiendo" percent={upload.percent} detail={formatUploadBytes(upload)} tone="brand" />;
}
