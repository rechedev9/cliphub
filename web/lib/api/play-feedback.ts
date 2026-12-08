import { apiFetch } from './edition-fetch.ts';
import type { Play } from './types.ts';

export type PlayRating = -1 | 0 | 1;

const JOB_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function canRatePlay(play: Pick<Play, 'id' | 'matchId' | 'death'>): boolean {
  return JOB_UUID_RE.test(play.matchId) && SEGMENT_ID_RE.test(play.id) && play.death === undefined;
}

export function playFeedbackUrl(options: { jobId: string; segmentId: string }): string {
  return `/api/demos/${encodeURIComponent(options.jobId)}/moments/${encodeURIComponent(options.segmentId)}/feedback`;
}

function parseRating(raw: unknown): PlayRating | undefined {
  if (typeof raw !== 'object' || raw === null || !('rating' in raw)) return undefined;
  const value = raw.rating;
  if (value === -1 || value === 0 || value === 1) return value;
  return undefined;
}

export async function submitPlayFeedback(options: {
  jobId: string;
  segmentId: string;
  rating: PlayRating;
}): Promise<PlayRating> {
  const response = await apiFetch(playFeedbackUrl({ jobId: options.jobId, segmentId: options.segmentId }), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: options.rating }),
  });
  if (!response.ok) {
    throw new Error(`play feedback ${response.status}`);
  }
  const body: unknown = await response.json().catch(() => null);
  return parseRating(body) ?? options.rating;
}
