import { FLOW_HREF, PRODUCE_FORMAT, PRODUCE_QUERY } from '../clips/routes.ts';

/** What a long video of the Vídeos largos flow films, by its `?video=` value. */
export const LONG_VIDEO_KIND = { match: 'partida', summary: 'resumen', cinematic: 'cinematica' } as const;
export type LongVideoKind = (typeof LONG_VIDEO_KIND)[keyof typeof LONG_VIDEO_KIND];

type ProduceQuery = Readonly<Record<string, string | string[] | undefined>>;

/** One player films the whole match or a summary of their kills; 2 to 5 players make a summary. */
export function longVideoKinds(povPlayers: number, cinematicPreview: boolean): LongVideoKind[] {
  if (povPlayers > 1) return [LONG_VIDEO_KIND.summary];
  const kinds: LongVideoKind[] = [LONG_VIDEO_KIND.match, LONG_VIDEO_KIND.summary];
  return cinematicPreview ? [...kinds, LONG_VIDEO_KIND.cinematic] : kinds;
}

/** The kind the URL asks for when the players allow it, else the first one offered. */
export function longVideoKind(kinds: readonly LongVideoKind[], requested: string | string[] | undefined): LongVideoKind {
  return kinds.find((kind) => kind === requested) ?? kinds[0];
}

/** The producer of one job on another kind, keeping the rest of its query. */
export function longVideoKindHref({ jobId, kind, query }: { jobId: string; kind: LongVideoKind; query: ProduceQuery }): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (key !== PRODUCE_QUERY.video && typeof value === 'string') params.set(key, value);
  }
  if (kind !== LONG_VIDEO_KIND.match) params.set(PRODUCE_QUERY.video, kind);
  const base = `${FLOW_HREF[PRODUCE_FORMAT.full]}/${encodeURIComponent(jobId)}`;
  return params.size > 0 ? `${base}?${params.toString()}` : base;
}

const VARIANT_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Crear horizontal in Mis vídeos: the summary producer of a Short's job, seeded from that Short. */
export function horizontalHref({ jobId, variant }: { jobId: string; variant: string }): string {
  const params = new URLSearchParams({ [PRODUCE_QUERY.video]: LONG_VIDEO_KIND.summary, [PRODUCE_QUERY.horizontal]: variant });
  return `${FLOW_HREF[PRODUCE_FORMAT.full]}/${encodeURIComponent(jobId)}?${params.toString()}`;
}

/** The Short variant a summary is made from, or null. */
export function parseHorizontalParam(query: ProduceQuery): string | null {
  const variant = query[PRODUCE_QUERY.horizontal];
  return typeof variant === 'string' && VARIANT_RE.test(variant) ? variant : null;
}
