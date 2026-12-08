import type { Play, ScoreComponent } from './types.ts';

/** What GET /api/jobs/{id}/moments (internal/moments) adds to a plan segment. */
export type MomentScore = {
  score: number;
  personalScore?: number;
  userRating?: -1 | 0 | 1;
  scoreComponents?: ScoreComponent[];
  killSpanSeconds?: number;
  reasons: string[];
  clutchWon?: boolean;
  winProbSwing?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function parseScoreComponents(raw: unknown): ScoreComponent[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ScoreComponent[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.code !== 'string') continue;
    const points = finite(item.points);
    if (points === undefined) continue;
    out.push({ code: item.code, points });
  }
  return out.length > 0 ? out : undefined;
}

/** Segment id → server score; plays the document does not name keep no score. */
export function parseMomentScores(body: unknown): Map<string, MomentScore> {
  const out = new Map<string, MomentScore>();
  const moments = isRecord(body) && Array.isArray(body.moments) ? body.moments : [];
  for (const moment of moments) {
    if (!isRecord(moment) || typeof moment.segment_id !== 'string') continue;
    const score = finite(moment.score);
    if (score === undefined) continue;
    const reasons = Array.isArray(moment.reason_codes) ? moment.reason_codes.filter((r): r is string => typeof r === 'string') : [];
    const entry: MomentScore = { score, reasons };
    const personalScore = finite(moment.personal_score);
    if (personalScore !== undefined && personalScore >= 0 && personalScore <= 1) {
      entry.personalScore = personalScore;
    }
    if (moment.user_rating === 1 || moment.user_rating === -1) {
      entry.userRating = moment.user_rating;
    }
    const components = parseScoreComponents(moment.score_components);
    if (components) entry.scoreComponents = components;
    const killSpan = finite(moment.kill_span_seconds);
    if (killSpan !== undefined && killSpan > 0) entry.killSpanSeconds = killSpan;
    if (typeof moment.clutch_won === 'boolean') entry.clutchWon = moment.clutch_won;
    const swing = finite(moment.win_prob_swing);
    if (swing !== undefined && swing !== 0) entry.winProbSwing = swing;
    out.set(moment.segment_id, entry);
  }
  return out;
}

/** Reads a moments response; any failure leaves the plays unscored, never fails the list. */
export async function readMomentScores(res: Response): Promise<Map<string, MomentScore> | undefined> {
  if (!res.ok) return undefined;
  return parseMomentScores(await res.json().catch(() => null));
}

export function withMomentScores(plays: Play[], scores: ReadonlyMap<string, MomentScore> | undefined): Play[] {
  if (!scores || scores.size === 0) return plays;
  return plays.map((play) => {
    const found = scores.get(play.id);
    return found ? { ...play, ...found } : play;
  });
}
