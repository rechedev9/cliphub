import type { CapturePreflightDisk } from './api/capture-preflight.ts';
import { formatBytes } from './storage.ts';

export type StorageDiskWarning = {
  readonly freeBytes: number;
  readonly requiredBytes: number;
  readonly shortfallBytes: number;
  readonly recoverableBytes: number | null;
};

export function storageDiskWarning(
  disk: CapturePreflightDisk | undefined,
  recoverableBytes: number | undefined,
): StorageDiskWarning | null {
  if (disk === undefined || !disk.known || !disk.low || disk.free_bytes === undefined) return null;
  return {
    freeBytes: disk.free_bytes,
    requiredBytes: disk.required_bytes,
    shortfallBytes: Math.max(0, disk.required_bytes - disk.free_bytes),
    recoverableBytes: recoverableBytes ?? null,
  };
}

export function diskShortfallText(warning: StorageDiskWarning): string {
  return `Para grabar y renderizar hacen falta ${formatBytes(warning.requiredBytes)}: faltan ${formatBytes(warning.shortfallBytes)}.`;
}

export function capturesAdvice(recoverableBytes: number | null): { readonly text: string; readonly action: boolean } {
  if (recoverableBytes === null) {
    return { text: 'Comprobando cuánto se puede liberar de capturas…', action: false };
  }
  if (recoverableBytes <= 0) {
    return { text: 'No hay capturas que puedas liberar.', action: false };
  }
  return { text: `Puedes liberar ${formatBytes(recoverableBytes)} de capturas.`, action: true };
}
