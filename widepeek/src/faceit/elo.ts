import type {
  FaceitMatchPlayer,
  FaceitPlayerMatchStatRow,
  TeamEloSummary,
} from './types';

export interface LevelThreshold {
  level: number;
  minElo: number;
  maxElo: number | null;
}

export interface LevelProgress {
  level: number;
  currentMinElo: number;
  nextLevelElo: number | null;
  nextTargetLabel: string;
  eloNeeded: number;
  progressPct: number;
  isChallenger: boolean;
}

export const CS2_LEVEL_THRESHOLDS: readonly LevelThreshold[] = [
  { level: 1, minElo: 100, maxElo: 500 },
  { level: 2, minElo: 501, maxElo: 750 },
  { level: 3, minElo: 751, maxElo: 900 },
  { level: 4, minElo: 901, maxElo: 1050 },
  { level: 5, minElo: 1051, maxElo: 1200 },
  { level: 6, minElo: 1201, maxElo: 1350 },
  { level: 7, minElo: 1351, maxElo: 1530 },
  { level: 8, minElo: 1531, maxElo: 1750 },
  { level: 9, minElo: 1751, maxElo: 2000 },
  { level: 10, minElo: 2001, maxElo: null },
];

const MAX_VALID_HISTORY_ELO = 10000;
const MAX_PLAUSIBLE_ELO_DELTA = 500;

function isValidHistoryElo(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_VALID_HISTORY_ELO;
}

function clampDelta(raw: number, kFactor: number): number {
  const safeMax = Math.max(1, kFactor - 1);
  if (!Number.isFinite(raw)) {
    return Math.min(safeMax, Math.max(1, Math.round(kFactor / 2)));
  }
  return Math.max(1, Math.min(safeMax, Math.round(raw)));
}

export function getSkillLevelForElo(elo: number): number {
  if (!Number.isFinite(elo) || elo < 100) {
    return 1;
  }
  for (let i = CS2_LEVEL_THRESHOLDS.length - 1; i >= 0; i -= 1) {
    if (elo >= CS2_LEVEL_THRESHOLDS[i].minElo) {
      return CS2_LEVEL_THRESHOLDS[i].level;
    }
  }
  return 1;
}

export function getLevelProgress(elo: number, challengerCutoff?: number | null): LevelProgress {
  const safeElo = Number.isFinite(elo) ? Math.max(0, elo) : 0;
  const level = getSkillLevelForElo(safeElo);
  const currentThreshold = CS2_LEVEL_THRESHOLDS[level - 1];
  const currentMinElo = currentThreshold.minElo;

  if (level < 10) {
    const nextThreshold = CS2_LEVEL_THRESHOLDS[level];
    const nextLevelElo = nextThreshold.minElo;
    const eloNeeded = Math.max(0, Math.round(nextLevelElo - safeElo));
    const span = Math.max(1, nextLevelElo - currentMinElo);
    const rawPct = ((safeElo - currentMinElo) / span) * 100;
    const progressPct = Math.max(0, Math.min(100, Math.round(rawPct)));
    return {
      level,
      currentMinElo,
      nextLevelElo,
      nextTargetLabel: `Lvl ${nextThreshold.level}`,
      eloNeeded,
      progressPct,
      isChallenger: false,
    };
  }

  const hasValidCutoff =
    typeof challengerCutoff === 'number' &&
    Number.isFinite(challengerCutoff) &&
    Math.round(challengerCutoff) > 2001;

  if (!hasValidCutoff) {
    return {
      level: 10,
      currentMinElo,
      nextLevelElo: null,
      nextTargetLabel: '2001+',
      eloNeeded: 0,
      progressPct: 100,
      isChallenger: false,
    };
  }

  const cutoff = Math.round(challengerCutoff);
  const isChallenger = safeElo >= cutoff;
  const eloNeeded = Math.max(0, Math.round(cutoff - safeElo));
  const span = Math.max(1, cutoff - currentMinElo);
  const rawPct = ((safeElo - currentMinElo) / span) * 100;
  const progressPct = Math.max(0, Math.min(100, Math.round(rawPct)));

  return {
    level: 10,
    currentMinElo,
    nextLevelElo: cutoff,
    nextTargetLabel: 'Challenger',
    eloNeeded,
    progressPct,
    isChallenger,
  };
}

export function calculateTeamEloSummary(
  faction1Players: FaceitMatchPlayer[],
  faction2Players: FaceitMatchPlayer[],
  kFactor = 50,
): TeamEloSummary {
  const safeK = Number.isFinite(kFactor) && kFactor >= 2 ? Math.round(kFactor) : 50;

  const valid1 = faction1Players
    .map((p) => p.elo)
    .filter((e) => typeof e === 'number' && Number.isFinite(e) && e > 0);
  const valid2 = faction2Players
    .map((p) => p.elo)
    .filter((e) => typeof e === 'number' && Number.isFinite(e) && e > 0);

  const faction1Total = valid1.reduce((sum, e) => sum + e, 0);
  const faction2Total = valid2.reduce((sum, e) => sum + e, 0);

  const rawAvg1 = valid1.length > 0 ? faction1Total / valid1.length : 0;
  const rawAvg2 = valid2.length > 0 ? faction2Total / valid2.length : 0;

  const faction1Avg = Math.round(rawAvg1);
  const faction2Avg = Math.round(rawAvg2);

  let faction1WinProb = 0.5;
  if (valid1.length > 0 && valid2.length > 0) {
    faction1WinProb = 1 / (1 + 10 ** ((rawAvg2 - rawAvg1) / 400));
  }
  const faction2WinProb = 1 - faction1WinProb;

  const faction1WinGain = clampDelta(safeK * (1 - faction1WinProb), safeK);
  const faction1LossDrop = clampDelta(safeK * faction1WinProb, safeK);
  const faction2WinGain = clampDelta(safeK * (1 - faction2WinProb), safeK);
  const faction2LossDrop = clampDelta(safeK * faction2WinProb, safeK);

  return {
    faction1Total,
    faction1Avg,
    faction2Total,
    faction2Avg,
    faction1WinGain,
    faction1LossDrop,
    faction2WinGain,
    faction2LossDrop,
    faction1WinProb,
    faction2WinProb,
  };
}

export function computeHistoryEloDeltas(rows: FaceitPlayerMatchStatRow[]): Map<string, number> {
  const collapsed: FaceitPlayerMatchStatRow[] = [];
  const indexByMatchId = new Map<string, number>();
  for (const row of rows) {
    if (!row.matchId) {
      collapsed.push(row);
      continue;
    }
    const existingIdx = indexByMatchId.get(row.matchId);
    if (existingIdx === undefined) {
      indexByMatchId.set(row.matchId, collapsed.length);
      collapsed.push(row);
    } else if (!isValidHistoryElo(collapsed[existingIdx].elo) && isValidHistoryElo(row.elo)) {
      collapsed[existingIdx] = { ...collapsed[existingIdx], elo: row.elo };
    }
  }

  const deltas = new Map<string, number>();
  for (let i = 0; i < collapsed.length - 1; i += 1) {
    const current = collapsed[i];
    const previous = collapsed[i + 1];
    if (!current.matchId) {
      continue;
    }
    if (current.date > 0 && previous.date > 0 && current.date < previous.date) {
      continue;
    }
    if (!isValidHistoryElo(current.elo) || !isValidHistoryElo(previous.elo)) {
      continue;
    }
    const delta = Math.round(current.elo - previous.elo);
    if (!Number.isFinite(delta) || Math.abs(delta) > MAX_PLAUSIBLE_ELO_DELTA) {
      continue;
    }
    deltas.set(current.matchId, delta);
  }
  return deltas;
}
