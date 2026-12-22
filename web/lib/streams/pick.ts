import type { StreamClipGroup, StreamClipRange, StreamPlay } from '../api/streams.ts';
import { clipsWithPlays, playCoveringClips, playIsCovered, playMoment, rankPlays } from './plays.ts';

const INITIAL_PICKS = 3;
const PENDING_PREFIX = 'cliphub.stream-pick-pending.';

export type PickCard = {
  id: string;
  title: string;
  start_seconds: number;
  end_seconds: number;
  frameSeconds: number;
  covering: StreamClipRange[];
  play: StreamPlay | null;
};

export function pickCards(plays: readonly StreamPlay[], clips: readonly StreamClipRange[]): PickCard[] {
  const cards: PickCard[] = rankPlays(plays).map((play) => ({
    id: play.id,
    title: play.label,
    start_seconds: play.start_seconds,
    end_seconds: play.end_seconds,
    frameSeconds: playMoment(play),
    covering: playCoveringClips(clips, play),
    play,
  }));
  const shown = new Set(cards.flatMap((card) => card.covering.map((clip) => clip.id)));
  for (const clip of clips) {
    if (shown.has(clip.id)) continue;
    cards.push({
      id: clip.id,
      title: clip.title?.trim() || 'Momento',
      start_seconds: clip.start_seconds,
      end_seconds: clip.end_seconds,
      frameSeconds: (clip.start_seconds + clip.end_seconds) / 2,
      covering: [clip],
      play: null,
    });
  }
  return cards;
}

export function withInitialPicks(plays: readonly StreamPlay[], newId: () => string): StreamClipRange[] {
  const picked: StreamPlay[] = [];
  const taken: StreamClipRange[] = [];
  for (const play of rankPlays(plays)) {
    if (picked.length === INITIAL_PICKS) break;
    if (playIsCovered(taken, play)) continue;
    picked.push(play);
    taken.push({ id: play.id, start_seconds: play.start_seconds, end_seconds: play.end_seconds });
  }
  return clipsWithPlays([], picked, newId);
}

export function untouchedPicks(card: PickCard, groups: readonly StreamClipGroup[] = []): boolean {
  return card.covering.every(
    (clip) =>
      !clip.edit &&
      clip.title === card.title &&
      clip.start_seconds === card.start_seconds &&
      clip.end_seconds === card.end_seconds &&
      !groups.some((group) => group.clip_ids.includes(clip.id)),
  );
}

export function pickCtaLabel(count: number): string {
  return count === 0 ? 'Elige una' : `Seguir con ${count}`;
}

export function markPicksPending(storage: Pick<Storage, 'setItem'>, jobId: string): void {
  try {
    storage.setItem(`${PENDING_PREFIX}${jobId}`, '1');
  } catch {
    return;
  }
}

export function takePendingPicks(storage: Pick<Storage, 'getItem' | 'removeItem'>, jobId: string): boolean {
  try {
    if (storage.getItem(`${PENDING_PREFIX}${jobId}`) === null) return false;
    storage.removeItem(`${PENDING_PREFIX}${jobId}`);
    return true;
  } catch {
    return false;
  }
}
