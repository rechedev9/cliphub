import type { StreamPlay } from '../api/streams.ts';

export const IGNORE_WARMUP_KEY = 'cliphub:streams:ignore-warmup';

export type WarmupView = { plays: readonly StreamPlay[]; leftOut: number };

export function withoutWarmup(plays: readonly StreamPlay[], ignore: boolean): WarmupView {
  if (!ignore) return { plays, leftOut: 0 };
  const kept = plays.filter((play) => !play.warmup);
  return { plays: kept, leftOut: plays.length - kept.length };
}

export function warmupNote({ ignore, leftOut, checked }: { ignore: boolean; leftOut: number; checked: boolean }): string {
  if (!ignore) return 'Las jugadas del calentamiento salen en la lista.';
  if (!checked) return 'Esta búsqueda no ha mirado el calentamiento. Vuelve a buscar las jugadas.';
  if (leftOut === 0) return 'No se ha dejado fuera ninguna jugada.';
  return leftOut === 1 ? '1 jugada del calentamiento fuera.' : `${leftOut} jugadas del calentamiento fuera.`;
}
