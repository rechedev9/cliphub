import type { DemoRowGroup } from './demo-rows.ts';

export type PickerEntry = { seriesId: string | null; rows: [DemoRowGroup, ...DemoRowGroup[]] };

export function foldSeriesRows(rows: readonly DemoRowGroup[]): PickerEntry[] {
  const series = new Map<string, [DemoRowGroup, ...DemoRowGroup[]]>();
  for (const row of rows) {
    const id = row.match.seriesId;
    if (id === undefined) continue;
    const group = series.get(id);
    if (group) group.push(row);
    else series.set(id, [row]);
  }
  const added = new Set<string>();
  return rows.flatMap((row): PickerEntry[] => {
    const id = row.match.seriesId;
    const group = id === undefined ? undefined : series.get(id);
    if (id === undefined || group === undefined || group.length < 2) return [{ seriesId: null, rows: [row] }];
    if (added.has(id)) return [];
    added.add(id);
    const [first, ...others] = [...group].sort((a, b) => a.match.playedAt.localeCompare(b.match.playedAt));
    return first ? [{ seriesId: id, rows: [first, ...others] }] : [];
  });
}
