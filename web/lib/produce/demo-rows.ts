import { HUB_ROW_STAGE, type HubMatch, type MatchOutput } from '../clips/hub.ts';

/** One demo of the "Demos cargadas" list: the job its row opens, and every job made from that demo. */
export type DemoRowGroup = HubMatch & { readonly jobIds: readonly string[] };

function byNewest(a: MatchOutput, b: MatchOutput): number {
  return b.video.createdAt - a.video.createdAt;
}

/** Title of the delete dialog of a demo row, naming only the map. */
export function demoDeleteTitle(mapName: string): string {
  return `¿Borrar la demo de ${mapName}?`;
}

/** What the bin deletes, for the confirm dialog: the Studio copy, its videos and captures.
 * The partida and its demo stay in Partidas. */
export function demoDeleteDescription(group: DemoRowGroup): string {
  const videos = group.shorts.length + group.fulls.length;
  if (videos === 0) {
    return 'Se borran esta copia de la demo y sus capturas. Si la partida está en Partidas, sigue ahí. No se puede deshacer.';
  }
  if (videos === 1) {
    return 'Se borran esta copia de la demo, su vídeo y sus capturas. Si la partida está en Partidas, sigue ahí. No se puede deshacer.';
  }
  return `Se borran esta copia de la demo, sus ${videos} vídeos y sus capturas. Si la partida está en Partidas, sigue ahí. No se puede deshacer.`;
}

/** Folds the jobs of one demo (another POV, a job from Analizar) into one row that opens the
 * newest ready job, else the newest, with the videos of all of them. `rows` are newest first. */
export function oneRowPerDemo(rows: readonly HubMatch[]): DemoRowGroup[] {
  const groups = new Map<string, [HubMatch, ...HubMatch[]]>();
  for (const row of rows) {
    const key = row.match.demoSha256 ?? `job:${row.match.id}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  }
  return Array.from(groups.values(), (group) => {
    const shown = group.find((row) => row.stage === HUB_ROW_STAGE.ready) ?? group[0];
    const seriesId = group.find((row) => row.match.seriesId !== undefined)?.match.seriesId;
    return {
      ...shown,
      match: seriesId === undefined ? shown.match : { ...shown.match, seriesId },
      shorts: group.flatMap((row) => row.shorts).sort(byNewest),
      fulls: group.flatMap((row) => row.fulls).sort(byNewest),
      jobIds: group.map((row) => row.match.id),
    };
  });
}
