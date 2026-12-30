'use client';

import type { ReactNode } from 'react';
import type { CapturePreflightDisk } from '@/lib/api/capture-preflight';
import { formatBytes } from '@/lib/storage';
import { capturesAdvice, diskShortfallText, storageDiskWarning } from '@/lib/storage-disk-warning';
import { Button } from '@/components/ds/button';
import { Surface } from '@/components/ds/surface';

export function StorageDiskWarning({
  disk,
  recoverableBytes,
  onReviewCaptures,
}: {
  disk: CapturePreflightDisk | undefined;
  recoverableBytes: number | undefined;
  onReviewCaptures: () => void;
}): ReactNode {
  const warning = storageDiskWarning(disk, recoverableBytes);
  if (warning === null) return null;
  const advice = capturesAdvice(warning.recoverableBytes);
  return (
    <Surface level="z2" radius="card" role="alert" className="flex flex-col gap-2 border-(--sp-warning)/50 p-4">
      <p className="flex items-center gap-2 text-[15px] font-semibold text-(--sp-ink-1)">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--sp-warning)" />
        {`Quedan ${formatBytes(warning.freeBytes)} libres`}
      </p>
      <p className="text-[13px] text-(--sp-ink-2)">{diskShortfallText(warning)}</p>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[13px] text-(--sp-ink-2)">{advice.text}</span>
        {advice.action ? (
          <Button type="button" size="sm" onClick={onReviewCaptures}>
            Revisar capturas
          </Button>
        ) : null}
      </div>
    </Surface>
  );
}
