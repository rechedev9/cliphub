'use client';

import type { ReactNode } from 'react';
import { CircleCheck } from 'lucide-react';

export function StreamStepPanel({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <aside className="flex min-w-0 flex-col gap-4 overflow-x-hidden">
      <h2 className="font-display text-sm font-semibold text-(--sp-ink-1)">{title}</h2>
      {children}
    </aside>
  );
}

export function StreamLayoutStep({
  needsFaceCrop,
  faceCropReviewed,
}: {
  needsFaceCrop: boolean;
  faceCropReviewed: boolean;
}): ReactNode {
  if (!needsFaceCrop) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-(--sp-ink-2)">Ajusta el marco sobre la cámara del streamer.</p>
      {faceCropReviewed ? (
        <p role="status" className="flex items-center gap-2 text-xs text-(--sp-success)">
          <CircleCheck aria-hidden className="size-4" />
          Cámara confirmada
        </p>
      ) : (
        <p role="status" className="text-xs text-(--sp-ink-3)">
          Cuando el marco encaje, confirma la cámara con el botón de abajo.
        </p>
      )}
    </div>
  );
}
