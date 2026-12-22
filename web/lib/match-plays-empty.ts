import { PLAN_READY_STATUSES } from './api/types.ts';

/** Pending parse must never share copy with a genuine zero-plays empty state. */
export const MATCH_PLAYS_ANALYZING_TITLE = 'Analizando la demo…';
export const MATCH_PLAYS_ANALYZING_DESCRIPTION =
  'Las jugadas aparecerán aquí en cuanto termine el análisis.';

export function matchPlaysEmptySentence(names: readonly string[]): string {
  if (names.length > 1) return 'Estos jugadores no tienen jugadas en esta partida.';
  const [name] = names;
  return name ? `${name} no tiene jugadas en esta partida.` : 'Este jugador no tiene jugadas en esta partida.';
}

/** True when the job status has a kill plan (or status is unknown — fixtures omit it). */
export function matchPlanReady(status: string | undefined): boolean {
  return status === undefined || PLAN_READY_STATUSES.has(status);
}
