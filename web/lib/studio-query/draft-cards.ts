import type { Match } from '../api/types.ts';
import { streamsApi, type StreamJob } from '../api/streams.ts';
import { prettyMapName, timeAgo } from '../format.ts';
import { streamTitle } from '../streams/title.ts';
import type { DraftKind, StudioDraftEntry } from './drafts.ts';

const DRAFT_KIND_LABEL: Record<DraftKind, string> = {
  short: 'Short',
  summary: 'Resumen',
  'full-demo': 'Demo completa',
  stream: 'Clips de stream',
};

export function draftCards({ drafts, matches, streams }: {
  drafts: readonly StudioDraftEntry[];
  matches: readonly Pick<Match, 'id' | 'map' | 'thumbnailUrl' | 'player'>[] | undefined;
  streams: readonly Pick<StreamJob, 'id' | 'title' | 'source_url' | 'edit_plan' | 'probe'>[] | undefined;
}) {
  const games = new Map(matches?.map((match) => [match.id, match]));
  const projects = new Map(streams?.map((job) => [job.id, job]));

  return drafts.flatMap((draft) => {
    const isStream = draft.kind === 'stream';
    const match = isStream ? undefined : games.get(draft.id);
    const stream = isStream ? projects.get(draft.id) : undefined;
    if (isStream ? streams && !stream : matches && !match) return [];
    const map = match?.map && match.map !== 'Unknown' ? match.map : undefined;
    const vodTitle = stream ? streamTitle(stream) : 'Borrador de stream';
    const demoTitle = [map ? prettyMapName(map) : 'Demo', match?.player?.trim()].filter(Boolean).join(' · ');
    const batch = draft.batchSize === 0 ? 'Lote · Sin selección' : 'Lote · ' + draft.batchSize + (draft.batchSize === 1 ? ' Short' : ' Shorts');
    return [{
      key: `draft:${draft.storageKey}`,
      sortAt: draft.savedAt ?? 0,
      title: draft.name || (isStream ? vodTitle : demoTitle),
      sourceTitle: isStream ? vodTitle : demoTitle,
      subtitle: [draft.seconds ? '≈ ' + draft.seconds + ' s' : null, draft.savedAt !== null ? timeAgo(draft.savedAt) : 'Listo para retomar'].filter(Boolean).join(' · '),
      href: draft.href,
      kindLabel: draft.batchSize === undefined ? DRAFT_KIND_LABEL[draft.kind] : batch,
      storageKey: draft.storageKey,
      kind: draft.kind,
      isDraft: true,
      ...(map ? { map } : {}),
      ...(match?.thumbnailUrl ? { posterUrl: match.thumbnailUrl } : {}),
      ...(stream?.probe?.duration_seconds ? { videoUrl: streamsApi.sourceUrl(stream.id) } : {}),
    }];
  });
}

export type DraftCard = ReturnType<typeof draftCards>[number];
