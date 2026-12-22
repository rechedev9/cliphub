import type { StreamPlay } from '../api/streams.ts';

export const IGNORE_WARMUP_KEY = 'cliphub:streams:ignore-warmup';

export type WarmupView = { plays: readonly StreamPlay[]; leftOut: number };

export type WarmupResult = { ignore: boolean; leftOut: number; unchecked: number; checked: boolean };

export function withoutWarmup(plays: readonly StreamPlay[], ignore: boolean): WarmupView {
  if (!ignore) return { plays, leftOut: 0 };
  const kept = plays.filter((play) => !play.warmup);
  return { plays: kept, leftOut: plays.length - kept.length };
}

export function uncheckedWarmup(plays: readonly StreamPlay[]): number {
  return plays.filter((play) => play.warmup_unchecked === true).length;
}

export function canRecheckWarmup({ ignore, unchecked, checked }: WarmupResult): boolean {
  return ignore && (!checked || unchecked > 0);
}

export function warmupNote({ ignore, leftOut, unchecked, checked }: WarmupResult): string {
  if (!ignore) return 'Las jugadas del calentamiento salen en la lista.';
  if (!checked) return 'Esta búsqueda no ha mirado el calentamiento. Vuelve a buscar las jugadas.';
  const notes = [leftOutNote(leftOut)];
  if (unchecked === 1) notes.push('No se ha podido comprobar 1 jugada: sigue en la lista.');
  else if (unchecked > 1) notes.push(`No se han podido comprobar ${unchecked} jugadas: siguen en la lista.`);
  return notes.join(' ');
}

function leftOutNote(leftOut: number): string {
  if (leftOut === 0) return 'No se ha dejado fuera ninguna jugada.';
  return leftOut === 1 ? '1 jugada del calentamiento fuera.' : `${leftOut} jugadas del calentamiento fuera.`;
}
