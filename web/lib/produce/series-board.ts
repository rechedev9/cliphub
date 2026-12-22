import { PLAN_READY_STATUSES, type Match, type SeriesDemo } from '../api/types.ts';
import { groupSeriesDemos } from '../series-grouping.ts';

export const SERIES_MAP_STATE = { ready: 'ready', analyzing: 'analyzing', failed: 'failed', unpicked: 'unpicked' } as const;
export type SeriesMapState = (typeof SERIES_MAP_STATE)[keyof typeof SERIES_MAP_STATE];

export function seriesMapState(status: string): SeriesMapState {
  if (PLAN_READY_STATUSES.has(status)) return SERIES_MAP_STATE.ready;
  if (status === 'failed') return SERIES_MAP_STATE.failed;
  if (status === 'scanned') return SERIES_MAP_STATE.unpicked;
  return SERIES_MAP_STATE.analyzing;
}

export type SeriesBoardDemo = SeriesDemo & { state: SeriesMapState; part: number | null };

export type SeriesPov = { steamId: string; name: string };

export function withoutReplacedFailures<T extends { fileName?: string; status: string }>(demos: readonly T[]): T[] {
  const alive = new Set(demos.filter((demo) => demo.status !== 'failed').map((demo) => demo.fileName));
  return demos.filter((demo) => demo.status !== 'failed' || demo.fileName === undefined || !alive.has(demo.fileName));
}

export function seriesBoardDemos(demos: readonly SeriesDemo[]): SeriesBoardDemo[] {
  return groupSeriesDemos(withoutReplacedFailures(demos)).flatMap((group) =>
    group.demos.map((demo, index) => ({
      ...demo,
      state: seriesMapState(demo.status),
      part: group.demos.length > 1 ? index + 1 : null,
    })),
  );
}

export function seriesPov(matches: readonly Match[], seriesId: string): SeriesPov | null {
  const counts = new Map<string, { pov: SeriesPov; count: number }>();
  for (const match of matches) {
    if (match.seriesId !== seriesId || !match.targetSteamId || !match.player) continue;
    const entry = counts.get(match.targetSteamId) ?? { pov: { steamId: match.targetSteamId, name: match.player }, count: 0 };
    entry.count += 1;
    counts.set(match.targetSteamId, entry);
  }
  const [best] = [...counts.values()].sort((a, b) => b.count - a.count);
  return best?.pov ?? null;
}

export function seriesReadySummary(states: readonly SeriesMapState[]): string {
  const ready = states.filter((state) => state === SERIES_MAP_STATE.ready).length;
  if (ready === states.length) return ready === 1 ? '1 mapa listo' : `${ready} mapas listos`;
  return `${ready} de ${states.length} mapas listos`;
}
