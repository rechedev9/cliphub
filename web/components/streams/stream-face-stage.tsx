'use client';

import type { ComponentProps, ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { streamVariantMeta, type NormalizedRect } from '@/lib/api/streams';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ds/button';
import { CropPicker } from '@/components/streams/crop-picker';
import { useStreamFrame } from '@/components/streams/stream-frame-session';
import { StreamPreview } from '@/components/streams/stream-preview';

export function StreamFaceStage({
  face,
  preview,
  playing,
  canPlay,
  previewError,
  onTogglePlay,
  onRetry,
}: {
  face: { rect: NormalizedRect; placed: boolean; disabled: boolean; onChange: (rect: NormalizedRect) => void } | null;
  preview: ComponentProps<typeof StreamPreview>;
  playing: boolean;
  canPlay: boolean;
  previewError: string | null;
  onTogglePlay: () => void;
  onRetry: () => void;
}): ReactNode {
  const { hasFrame } = useStreamFrame();
  const { landscape } = streamVariantMeta(preview.variant);
  return (
    <div className="flex flex-col gap-2" data-stream-face-stage>
      <div className="flex items-stretch justify-center gap-4 max-sm:flex-col sm:h-[clamp(220px,52dvh,640px)]">
        {face ? (
          <div className="flex min-w-0 flex-1 max-sm:h-[30dvh] max-sm:flex-none">
            <CropPicker {...face} />
          </div>
        ) : null}
        <div
          className={cn(
            'flex items-center justify-center [container-type:size] max-sm:h-[42dvh] max-sm:w-full',
            landscape ? 'min-w-0 flex-1 max-sm:flex-none' : 'aspect-[9/16] h-full shrink-0',
          )}
        >
          <StreamPreview {...preview} className={landscape ? 'w-[min(100cqw,177.78cqh)]' : 'w-[min(100cqw,56.25cqh)]'} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" disabled={!canPlay} onClick={onTogglePlay}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
          {playing ? 'Pausar' : 'Ver el Short'}
        </Button>
        {!hasFrame && !previewError ? (
          <p role="status" className="text-xs text-(--sp-ink-3)">Cargando el primer fotograma...</p>
        ) : null}
        {previewError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-(--sp-danger)">
            <p>{previewError}</p>
            <Button variant="secondary" size="sm" onClick={onRetry}>Reintentar</Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
