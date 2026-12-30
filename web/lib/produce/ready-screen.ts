import { PRODUCE_FORMAT, type ProduceFormat } from '../clips/routes.ts';
import type { Play } from '../api/types.ts';

export type ProduceReadyScreen = 'kills-error' | 'summary-empty' | 'episode-empty' | 'producer';

export function produceReadyScreen({
  format,
  multiPov,
  kills,
  deaths,
  killsError,
}: {
  format: ProduceFormat;
  multiPov: boolean;
  kills: readonly Play[] | undefined;
  deaths: readonly Play[];
  killsError: boolean;
}): ProduceReadyScreen {
  if (killsError && kills === undefined) return 'kills-error';
  const unavailable = (kills?.length ?? 0) === 0 && deaths.length === 0;
  if (!unavailable) return 'producer';
  if (format === PRODUCE_FORMAT.full && !multiPov) return 'summary-empty';
  return 'episode-empty';
}
