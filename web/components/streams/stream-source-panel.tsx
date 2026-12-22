'use client';

import type { ReactNode } from 'react';
import { Info, Link2 } from 'lucide-react';
import type { StreamSourceKind } from '@/lib/api/streams';
import { formatUploadBytes, uploadSent, type UploadProgress } from '@/lib/api/upload';
import { isStreamURLValidationError } from '@/lib/streams/plan';
import { Dropzone } from '@/components/ds/dropzone';
import { Input } from '@/components/ds/input';
import { SegmentedControl } from '@/components/ds/segmented-control';
import { OperationProgress } from '@/components/produce/workspace-status';
import { cn } from '@/lib/utils';

export type StreamImportError = { source: 'url' | 'file'; message: string };

const KIND_COPY: Record<StreamSourceKind, { placeholder: string; result: string }> = {
  clip: {
    placeholder: 'Pega el enlace de un clip de Twitch, YouTube o Kick',
    result: 'Un vídeo corto: lo pasas a vertical, eliges el aspecto y lo exportas como un Short.',
  },
  vod: {
    placeholder: 'Pega el enlace del VOD de Twitch, YouTube o Kick',
    result: 'Un directo entero: buscamos tus jugadas, eliges tus momentos para los Shorts verticales y, si quieres, haces un resumen horizontal.',
  },
};

export const STREAM_IMPORT_FORM_ID = 'stream-import-form';

export function StreamSourcePanel({
  sourceKind,
  sourceUrl,
  title,
  submitting,
  upload = null,
  error,
  onSourceKindChange,
  onSourceUrlChange,
  onTitleChange,
  onSubmitUrl,
  onSubmitFile,
}: {
  sourceKind: StreamSourceKind;
  sourceUrl: string;
  title: string;
  submitting: boolean;
  upload?: UploadProgress | null;
  error: StreamImportError | null;
  onSourceKindChange: (kind: StreamSourceKind) => void;
  onSourceUrlChange: (value: string) => void;
  onTitleChange: (value: string) => void;
  onSubmitUrl: () => void;
  onSubmitFile: (file: File) => void;
}): ReactNode {
  const urlError = error !== null && isStreamURLValidationError(error.message) ? error.message : null;
  const importError = error !== null && urlError === null ? error : null;

  return (
    <section aria-labelledby="stream-source-title" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 id="stream-source-title" className="font-display text-base font-semibold text-(--sp-ink-1)">
          De tu directo a Shorts
        </h1>
        <p className="text-xs text-(--sp-ink-2)">
          Pega el enlace de un VOD o de un clip, o sube tu grabación MP4.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="stream-kind-label" className="text-xs font-medium text-(--sp-ink-2)">
          Qué vas a importar
        </span>
        <SegmentedControl
          aria-label="Qué vas a importar"
          fullWidth
          value={sourceKind}
          onValueChange={(next) => onSourceKindChange(next)}
          options={[
            { value: 'vod', label: 'VOD completo', disabled: submitting },
            { value: 'clip', label: 'Clip', disabled: submitting },
          ]}
        />
      </div>

      <form
        id={STREAM_IMPORT_FORM_ID}
        className="flex min-w-0 flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!submitting) onSubmitUrl();
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="stream-url" className="text-xs font-medium text-(--sp-ink-2)">
            Enlace del vídeo
          </label>
          <div className="relative flex items-center">
            <Link2 aria-hidden className="pointer-events-none absolute left-2.5 size-4 text-(--sp-ink-3)" />
            <Input
              id="stream-url"
              aria-label="Enlace del vídeo de Twitch, YouTube o Kick"
              placeholder={KIND_COPY[sourceKind].placeholder}
              autoComplete="off"
              spellCheck={false}
              inputMode="url"
              value={sourceUrl}
              disabled={submitting}
              aria-invalid={urlError !== null || undefined}
              aria-describedby={urlError ? 'stream-url-error stream-source-hint' : 'stream-source-hint'}
              onChange={(e) => onSourceUrlChange(e.target.value)}
              className={cn('pl-8', urlError && 'border-(--sp-danger)')}
            />
          </div>
          {urlError ? (
            <p id="stream-url-error" role="alert" className="text-xs text-(--sp-danger)">
              {urlError}
            </p>
          ) : null}
          {importError?.source === 'url' ? (
            <p role="alert" className="text-xs text-(--sp-danger)">
              {importError.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="stream-title" className="text-xs font-medium text-(--sp-ink-2)">
              Nombre del proyecto
            </label>
            <span id="stream-title-hint" className="text-[11px] text-(--sp-ink-3)">
              Opcional
            </span>
          </div>
          <Input
            id="stream-title"
            aria-describedby="stream-title-hint"
            placeholder="Ej. Clutch 1v4"
            value={title}
            disabled={submitting}
            onChange={(e) => onTitleChange(e.target.value)}
          />
        </div>
      </form>

      <div className="flex flex-col gap-2 border-t border-(--sp-hairline) pt-3">
        <span className="text-xs font-medium text-(--sp-ink-2)">¿Lo tienes en el PC?</span>
        <Dropzone
          variant="compact"
          accept="video/mp4,.mp4"
          multiple={false}
          disabled={submitting}
          busy={submitting && upload !== null}
          busyLabel="Subiendo grabación..."
          inputAriaLabel="Seleccionar archivo MP4"
          title="Arrastra un archivo MP4 o pulsa para elegir"
          description="Se importa directamente en este PC sin volver a descargarlo."
          error={importError?.source === 'file' ? importError.message : null}
          onFiles={(files) => {
            const file = files[0];
            if (file) onSubmitFile(file);
          }}
        />
        {upload ? <FileUploadProgress upload={upload} /> : null}
      </div>

      <p id="stream-source-hint" className="flex items-start gap-2 border-t border-(--sp-hairline) pt-3 text-xs text-(--sp-ink-3)">
        <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{KIND_COPY[sourceKind].result}</span>
      </p>
    </section>
  );
}

function FileUploadProgress({ upload }: { upload: UploadProgress }): ReactNode {
  if (uploadSent(upload)) {
    return <OperationProgress stage="Importando..." tone="brand" />;
  }
  return <OperationProgress stage="Subiendo" percent={upload.percent} detail={formatUploadBytes(upload)} tone="brand" />;
}
