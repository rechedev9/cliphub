'use client';

import type { ReactNode } from 'react';
import { Film } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StreamRenderState } from '@/lib/api/streams';
import type { StreamShort } from '@/lib/streams/groups';
import { formatStreamClock } from '@/lib/streams/plan';
import { shortsWord, streamRenderQueued } from '@/lib/streams/editor';
import { streamRenderProgressView } from '@/lib/streams/render-progress';
import { OperationProgress } from '@/components/produce/workspace-status';
import { Badge } from '@/components/ds/badge';
import { Surface } from '@/components/ds/surface';
import { useElapsedSeconds } from '@/components/streams/use-elapsed-seconds';

export function StreamRenderStage({
  shorts,
  renderState,
  variantLabel,
  landscape,
}: {
  shorts: StreamShort[];
  renderState: StreamRenderState | null;
  variantLabel: string;
  landscape: boolean;
}): ReactNode {
  const elapsed = useElapsedSeconds(true);
  const queued = streamRenderQueued(renderState);
  const stage = queued ? 'En cola' : 'Creando vídeos';
  const progress = queued ? null : streamRenderProgressView(renderState?.render_progress);
  const scope = `${variantLabel} · ${landscape ? '1920×1080' : '1080×1920'}`;

  return (
    <Surface asChild level="z1" rim className="p-3.5">
      <section className="flex flex-col gap-4">
        <h2 className="font-display text-xs font-semibold text-(--sp-ink-1)">Exportación</h2>

        <OperationProgress
          stage={stage}
          detail={progress ? `${progress.clipLabel} · ${scope}` : `${shortsWord(shorts.length)} · ${scope}`}
          percent={progress?.percent}
          elapsedSec={elapsed}
          tone="brand"
        />

        <ul className="grid grid-cols-2 gap-3">
          {shorts.map((short, index) => (
            <li key={short.id} className="flex flex-col gap-2">
              <div className={cn(landscape ? 'aspect-video' : 'aspect-9/16', 'relative flex w-full items-center justify-center overflow-hidden rounded-[var(--sp-radius-control)] border border-(--sp-hairline) bg-(--sp-surface-shell)')}>
                <Badge size="sm" className="absolute top-2 left-2 font-mono">
                  {String(index + 1).padStart(2, '0')}
                </Badge>
                <Film aria-hidden className="size-6 text-(--sp-ink-3)" />
              </div>
              <p className="truncate text-xs text-(--sp-ink-2)">{short.title}</p>
              <p className="text-[11px] tabular-nums text-(--sp-ink-3)">{formatStreamClock(short.durationSeconds)}</p>
            </li>
          ))}
        </ul>
      </section>
    </Surface>
  );
}
