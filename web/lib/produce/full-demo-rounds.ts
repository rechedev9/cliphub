import { roundListLabel } from '../library/analysis-video.ts';

export function toggleRound({
  chosen,
  round,
  all,
}: {
  chosen: readonly number[];
  round: number;
  all: readonly number[];
}): readonly number[] | null {
  const next = new Set(chosen);
  if (!next.delete(round)) next.add(round);
  if (next.size === 0 || (all.length > 0 && all.every((entry) => next.has(entry)))) return null;
  return [...next].sort((a, b) => a - b);
}

export function roundsSummary(chosen: readonly number[]): string {
  if (chosen.length === 0) return 'Todas las rondas';
  const list = roundListLabel(chosen);
  return chosen.length === 1 ? `Ronda ${list}` : `Rondas ${list}`;
}
