import { computeHistoryEloDeltas } from './elo';
import type {
  FaceitMatchPlayer,
  FaceitPlayerMatchStatRow,
  PlayerMapSummary,
  PlayerRecentSummary,
  TeamMapVetoStat,
  TeamRecentStatsSummary,
} from './types';

const NON_5V5_TOKENS = [
  '1v1',
  '2v2',
  '3v3',
  '4v4',
  '1on1',
  '2on2',
  'wingman',
  'hub_1v1',
  'retake',
  'deathmatch',
] as const;
const AIM_TOKEN_RE = /(?:^|[^a-z0-9])aim(?:[^a-z0-9]|$)/;

export function isFiveVsFiveMode(gameMode?: string): boolean {
  if (!gameMode) {
    return true;
  }
  const normalized = gameMode.trim().toLowerCase();
  if (normalized.length === 0 || normalized.includes('5v5')) {
    return true;
  }
  if (AIM_TOKEN_RE.test(normalized)) {
    return false;
  }
  return !NON_5V5_TOKENS.some((token) => normalized.includes(token));
}

export function detectLowMatchesSmurf(
  totalMatches: number | null,
  winRate: number,
  kdRatio: number,
  elo: number,
  recentMatchesCount?: number,
): boolean {
  if (totalMatches === null || !Number.isFinite(totalMatches) || totalMatches < 10) {
    return false;
  }
  if (
    recentMatchesCount !== undefined &&
    (!Number.isFinite(recentMatchesCount) || recentMatchesCount < 3)
  ) {
    return false;
  }
  if (!Number.isFinite(winRate) || !Number.isFinite(kdRatio) || !Number.isFinite(elo)) {
    return false;
  }
  if (totalMatches <= 180 && winRate >= 62 && kdRatio >= 1.25) {
    return true;
  }
  if (totalMatches <= 100 && elo >= 1800 && winRate >= 55) {
    return true;
  }
  return false;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function parseFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    let normalized = value.trim();
    if (normalized.length === 0) {
      return null;
    }
    if (normalized.endsWith('%')) {
      normalized = normalized.slice(0, -1).trim();
    }
    if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(normalized)) {
      normalized = normalized.replaceAll(',', '');
    }
    if (normalized.length === 0) {
      return null;
    }
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseDateMs(value: unknown): number {
  const numeric = parseFiniteNumber(value);
  if (numeric !== null && numeric >= 0) {
    return numeric;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 0;
}

function roundTwo(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

export function normalizeMapName(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (cleaned.length === 0) {
    return '';
  }
  if (cleaned === 'dust_2' || cleaned === 'dust2' || cleaned === 'de_dust_2') {
    return 'de_dust2';
  }
  if (cleaned.startsWith('de_') || cleaned.startsWith('cs_')) {
    return cleaned;
  }
  return `de_${cleaned}`;
}

export function normalizeMatchStatRow(raw: Record<string, unknown>): FaceitPlayerMatchStatRow | null {
  const matchId = asString(raw.matchId) || asString(raw.match_id);
  if (!matchId) {
    return null;
  }

  const game = (asString(raw.game) || asString(raw.gameId) || 'cs2').toLowerCase();
  const map = normalizeMapName(asString(raw.i1) || asString(raw.map));
  const date = parseDateMs(raw.date ?? raw.updated_at ?? raw.created_at);

  const rawElo = parseFiniteNumber(raw.elo);
  const elo = rawElo !== null && rawElo > 0 ? rawElo : undefined;

  const resultVal = raw.i10 ?? raw.won ?? raw.result;
  const won = resultVal === '1' || resultVal === 1 || resultVal === true;

  const kills = Math.max(0, parseFiniteNumber(raw.i6 ?? raw.kills) ?? 0);
  const deaths = Math.max(0, parseFiniteNumber(raw.i8 ?? raw.deaths) ?? 0);
  const assists = Math.max(0, parseFiniteNumber(raw.i7 ?? raw.assists) ?? 0);
  const headshots = Math.max(0, parseFiniteNumber(raw.i13 ?? raw.headshots) ?? 0);
  const rounds = Math.max(0, parseFiniteNumber(raw.i12 ?? raw.rounds) ?? 0);

  const directHsPct = parseFiniteNumber(raw.c4 ?? raw.headshotPct ?? raw.hsPct);
  let headshotPct = 0;
  if (directHsPct !== null && directHsPct >= 0) {
    headshotPct = directHsPct;
  } else if (kills > 0) {
    headshotPct = roundTwo((headshots / kills) * 100);
  }

  const directKd = parseFiniteNumber(raw.c2 ?? raw.kdRatio);
  let kdRatio = 0;
  if (directKd !== null && directKd >= 0) {
    kdRatio = directKd;
  } else if (deaths > 0) {
    kdRatio = roundTwo(kills / deaths);
  } else {
    kdRatio = kills;
  }

  const directKr = parseFiniteNumber(raw.c3 ?? raw.krRatio);
  let krRatio = 0;
  if (directKr !== null && directKr >= 0) {
    krRatio = directKr;
  } else if (rounds > 0) {
    krRatio = roundTwo(kills / rounds);
  }

  const directAdr = parseFiniteNumber(raw.c10 ?? raw.adr ?? raw.ADR);
  let adr = 0;
  if (directAdr !== null && directAdr >= 0) {
    adr = directAdr;
  } else {
    const damage = parseFiniteNumber(raw.i19 ?? raw.damage);
    if (damage !== null && damage >= 0 && rounds > 0) {
      adr = roundTwo(damage / rounds);
    }
  }

  const score = asString(raw.i18) || asString(raw.score);
  const competitionId = asString(raw.competitionId) || asString(raw.competition_id) || undefined;
  const gameMode =
    asString(raw.gameMode) || asString(raw.game_mode) || asString(raw.competitionId) || undefined;
  const teamId = asString(raw.teamId) || asString(raw.team_id) || undefined;

  return {
    matchId,
    competitionId,
    game,
    gameMode,
    map,
    date,
    elo,
    won,
    kills,
    deaths,
    assists,
    headshots,
    headshotPct,
    krRatio,
    kdRatio,
    adr,
    rounds,
    score,
    teamId,
  };
}

interface MapAccumulator {
  matches: number;
  wins: number;
  kills: number;
  deaths: number;
  headshots: number;
  hsKills: number;
  hasHeadshotCounts: boolean;
  hsPctSum: number;
  kdSum: number;
  adrSum: number;
}

export interface SummarizePlayerStatsOptions {
  totalMatches?: number | null;
  elo?: number;
  only5v5?: boolean;
}

export function summarizePlayerRecentStats(
  playerId: string,
  rows: FaceitPlayerMatchStatRow[],
  windowSize = 30,
  options?: SummarizePlayerStatsOptions,
): PlayerRecentSummary {
  const safeWindow = Number.isFinite(windowSize) && windowSize > 0 ? Math.floor(windowSize) : 30;
  const only5v5 = options?.only5v5 ?? true;
  const filteredRows = only5v5 ? rows.filter((row) => isFiveVsFiveMode(row.gameMode)) : rows;
  const effectiveRows = filteredRows.length > 0 ? filteredRows : rows;
  const recent = effectiveRows.slice(0, safeWindow);
  const matchesCount = recent.length;
  const totalMatches = options?.totalMatches ?? null;

  if (matchesCount === 0) {
    return {
      playerId,
      matchesCount: 0,
      totalMatches,
      winRate: 0,
      avgKills: 0,
      avgDeaths: 0,
      avgAssists: 0,
      kdRatio: 0,
      krRatio: 0,
      hsPct: 0,
      adr: 0,
      streakType: null,
      streakCount: 0,
      recentResults: [],
      mapStats: {},
      lastMatchEloDelta: null,
      isLowMatchesSmurf: false,
    };
  }

  let wins = 0;
  let totalKills = 0;
  let totalDeaths = 0;
  let totalAssists = 0;
  let totalRounds = 0;
  let totalHeadshots = 0;
  let totalHsKills = 0;
  let hasHeadshotCounts = false;
  let hsPctSum = 0;
  let kdSum = 0;
  let krSum = 0;
  let adrSum = 0;

  const recentResults: boolean[] = [];
  const mapAccumulators = new Map<string, MapAccumulator>();

  for (const row of recent) {
    if (row.won) {
      wins += 1;
    }
    recentResults.push(row.won);
    totalKills += row.kills;
    totalDeaths += row.deaths;
    totalAssists += row.assists;
    totalRounds += row.rounds;
    const rowHasHsCount = row.headshots > 0 || row.headshotPct === 0;
    if (row.headshots > 0) {
      hasHeadshotCounts = true;
    }
    if (rowHasHsCount && row.kills > 0) {
      totalHeadshots += row.headshots;
      totalHsKills += row.kills;
    }
    hsPctSum += row.headshotPct;
    kdSum += row.kdRatio;
    krSum += row.krRatio;
    adrSum += row.adr;

    const mapKey = normalizeMapName(row.map);
    if (!mapKey) {
      continue;
    }
    let acc = mapAccumulators.get(mapKey);
    if (!acc) {
      acc = {
        matches: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        headshots: 0,
        hsKills: 0,
        hasHeadshotCounts: false,
        hsPctSum: 0,
        kdSum: 0,
        adrSum: 0,
      };
      mapAccumulators.set(mapKey, acc);
    }
    acc.matches += 1;
    if (row.won) {
      acc.wins += 1;
    }
    acc.kills += row.kills;
    acc.deaths += row.deaths;
    if (row.headshots > 0) {
      acc.hasHeadshotCounts = true;
    }
    if (rowHasHsCount && row.kills > 0) {
      acc.headshots += row.headshots;
      acc.hsKills += row.kills;
    }
    acc.hsPctSum += row.headshotPct;
    acc.kdSum += row.kdRatio;
    acc.adrSum += row.adr;
  }

  const firstWon = recent[0].won;
  let consecutive = 0;
  for (const row of recent) {
    if (row.won === firstWon) {
      consecutive += 1;
    } else {
      break;
    }
  }

  let streakType: 'W' | 'L' | null = null;
  let streakCount = 0;
  if (consecutive >= 2) {
    streakType = firstWon ? 'W' : 'L';
    streakCount = consecutive;
  }

  let kdRatio = 0;
  if (totalDeaths > 0) {
    kdRatio = roundTwo(totalKills / totalDeaths);
  } else if (totalKills > 0) {
    kdRatio = roundTwo(totalKills);
  } else {
    kdRatio = roundTwo(kdSum / matchesCount);
  }

  const krRatio = totalRounds > 0 ? roundTwo(totalKills / totalRounds) : roundTwo(krSum / matchesCount);

  let hsPct = 0;
  if (hasHeadshotCounts && totalHsKills > 0 && totalHsKills === totalKills) {
    hsPct = roundTwo((totalHeadshots / totalHsKills) * 100);
  } else if (hasHeadshotCounts && totalHsKills > 0 && hsPctSum === 0) {
    hsPct = roundTwo((totalHeadshots / totalHsKills) * 100);
  } else if (hsPctSum > 0 || !hasHeadshotCounts) {
    hsPct = roundTwo(hsPctSum / matchesCount);
  } else if (totalHsKills > 0) {
    hsPct = roundTwo((totalHeadshots / totalHsKills) * 100);
  }

  const mapStats: Record<string, PlayerMapSummary> = {};
  for (const [mapKey, acc] of mapAccumulators.entries()) {
    let mapKd = 0;
    if (acc.deaths > 0) {
      mapKd = roundTwo(acc.kills / acc.deaths);
    } else if (acc.kills > 0) {
      mapKd = roundTwo(acc.kills);
    } else {
      mapKd = roundTwo(acc.kdSum / acc.matches);
    }

    let mapHsPct = 0;
    if (acc.hasHeadshotCounts && acc.hsKills > 0 && acc.hsKills === acc.kills) {
      mapHsPct = roundTwo((acc.headshots / acc.hsKills) * 100);
    } else if (acc.hasHeadshotCounts && acc.hsKills > 0 && acc.hsPctSum === 0) {
      mapHsPct = roundTwo((acc.headshots / acc.hsKills) * 100);
    } else if (acc.hsPctSum > 0 || !acc.hasHeadshotCounts) {
      mapHsPct = roundTwo(acc.hsPctSum / acc.matches);
    } else if (acc.hsKills > 0) {
      mapHsPct = roundTwo((acc.headshots / acc.hsKills) * 100);
    }

    mapStats[mapKey] = {
      map: mapKey,
      matches: acc.matches,
      wins: acc.wins,
      winRate: roundTwo((acc.wins / acc.matches) * 100),
      kdRatio: mapKd,
      adr: roundTwo(acc.adrSum / acc.matches),
      hsPct: mapHsPct,
    };
  }

  const deltas = computeHistoryEloDeltas(effectiveRows);
  const lastMatchEloDelta = deltas.get(recent[0].matchId) ?? null;
  const winRate = roundTwo((wins / matchesCount) * 100);
  const latestValidElo = recent.find(
    (row) => typeof row.elo === 'number' && Number.isFinite(row.elo) && row.elo > 0,
  )?.elo;
  const elo = options?.elo ?? latestValidElo ?? 0;

  return {
    playerId,
    matchesCount,
    totalMatches,
    winRate,
    avgKills: roundTwo(totalKills / matchesCount),
    avgDeaths: roundTwo(totalDeaths / matchesCount),
    avgAssists: roundTwo(totalAssists / matchesCount),
    kdRatio,
    krRatio,
    hsPct,
    adr: roundTwo(adrSum / matchesCount),
    streakType,
    streakCount,
    recentResults,
    mapStats,
    lastMatchEloDelta,
    isLowMatchesSmurf: detectLowMatchesSmurf(totalMatches, winRate, kdRatio, elo, matchesCount),
  };
}

export function computeTeamRecentStats(
  roster: FaceitMatchPlayer[],
  summaries: Map<string, PlayerRecentSummary>,
): TeamRecentStatsSummary {
  let statsCount = 0;
  let winRateSum = 0;
  let kdSum = 0;
  let krSum = 0;
  let adrSum = 0;
  let totalMatches = 0;
  let skillSum = 0;
  let skillCount = 0;

  for (const player of roster) {
    if (
      typeof player.gameSkillLevel === 'number' &&
      Number.isFinite(player.gameSkillLevel) &&
      player.gameSkillLevel > 0
    ) {
      skillSum += player.gameSkillLevel;
      skillCount += 1;
    }

    const summary = summaries.get(player.id);
    if (!summary) {
      continue;
    }

    if (
      typeof summary.totalMatches === 'number' &&
      Number.isFinite(summary.totalMatches) &&
      summary.totalMatches >= 0
    ) {
      totalMatches += Math.round(summary.totalMatches);
    }

    if (summary.matchesCount <= 0) {
      continue;
    }

    statsCount += 1;
    winRateSum += Number.isFinite(summary.winRate) ? summary.winRate : 0;
    kdSum += Number.isFinite(summary.kdRatio) ? summary.kdRatio : 0;
    krSum += Number.isFinite(summary.krRatio) ? summary.krRatio : 0;
    adrSum += Number.isFinite(summary.adr) ? summary.adr : 0;
  }

  const avgSkillLevel =
    skillCount > 0 ? Math.max(1, Math.min(10, Math.round(skillSum / skillCount))) : 0;

  return {
    avgWinRate: statsCount > 0 ? roundTwo(winRateSum / statsCount) : 0,
    avgKd: statsCount > 0 ? roundTwo(kdSum / statsCount) : 0,
    avgKr: statsCount > 0 ? roundTwo(krSum / statsCount) : 0,
    avgAdr: statsCount > 0 ? roundTwo(adrSum / statsCount) : 0,
    totalMatches,
    avgSkillLevel,
  };
}

function aggregateTeamMap(
  summaries: PlayerRecentSummary[],
  mapKey: string,
): { matches: number; winRate: number | null } {
  let matches = 0;
  let wins = 0;
  for (const summary of summaries) {
    const entry = summary.mapStats[mapKey];
    if (!entry) {
      continue;
    }
    matches += entry.matches;
    wins += entry.wins;
  }
  return {
    matches,
    winRate: matches > 0 ? roundTwo((wins / matches) * 100) : null,
  };
}

export function computeTeamMapVetoStats(
  faction1Summaries: PlayerRecentSummary[],
  faction2Summaries: PlayerRecentSummary[],
  maps: string[],
  userFaction?: 'faction1' | 'faction2' | null,
): TeamMapVetoStat[] {
  const entries: Array<{
    map: string;
    faction1Matches: number;
    faction1WinRate: number | null;
    faction2Matches: number;
    faction2WinRate: number | null;
  }> = [];

  const seenMaps = new Set<string>();
  for (const rawMap of maps) {
    const mapKey = normalizeMapName(rawMap);
    if (!mapKey || seenMaps.has(mapKey)) {
      continue;
    }
    seenMaps.add(mapKey);
    const f1 = aggregateTeamMap(faction1Summaries, mapKey);
    const f2 = aggregateTeamMap(faction2Summaries, mapKey);
    entries.push({
      map: mapKey,
      faction1Matches: f1.matches,
      faction1WinRate: f1.winRate,
      faction2Matches: f2.matches,
      faction2WinRate: f2.winRate,
    });
  }

  if (entries.length === 0) {
    return [];
  }

  let f1Max = 0;
  let f1Min = entries[0].faction1Matches;
  let f2Max = 0;
  let f2Min = entries[0].faction2Matches;

  for (const entry of entries) {
    if (entry.faction1Matches > f1Max) {
      f1Max = entry.faction1Matches;
    }
    if (entry.faction1Matches < f1Min) {
      f1Min = entry.faction1Matches;
    }
    if (entry.faction2Matches > f2Max) {
      f2Max = entry.faction2Matches;
    }
    if (entry.faction2Matches < f2Min) {
      f2Min = entry.faction2Matches;
    }
  }

  const friendlyIsF1 = userFaction !== 'faction2';
  let bestBanIdx = -1;
  let bestBanScore = -Infinity;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const friendlyMatches = friendlyIsF1 ? entry.faction1Matches : entry.faction2Matches;
    const friendlyWr = friendlyIsF1 ? entry.faction1WinRate : entry.faction2WinRate;
    const enemyMatches = friendlyIsF1 ? entry.faction2Matches : entry.faction1Matches;
    const enemyWr = friendlyIsF1 ? entry.faction2WinRate : entry.faction1WinRate;

    if (enemyMatches < 5 || enemyWr === null || enemyWr < 55) {
      continue;
    }
    const hasBanEdge =
      friendlyMatches < 3 || (friendlyWr !== null && enemyWr - friendlyWr >= 8);
    if (!hasBanEdge) {
      continue;
    }
    const diff = friendlyMatches >= 3 && friendlyWr !== null ? enemyWr - friendlyWr : enemyWr - 50;
    const score = enemyWr + diff + Math.min(enemyMatches, 20) * 0.25;
    if (score > bestBanScore) {
      bestBanScore = score;
      bestBanIdx = i;
    }
  }

  let bestPickIdx = -1;
  let bestPickScore = -Infinity;

  for (let i = 0; i < entries.length; i += 1) {
    if (i === bestBanIdx) {
      continue;
    }
    const entry = entries[i];
    const friendlyMatches = friendlyIsF1 ? entry.faction1Matches : entry.faction2Matches;
    const friendlyWr = friendlyIsF1 ? entry.faction1WinRate : entry.faction2WinRate;
    const enemyMatches = friendlyIsF1 ? entry.faction2Matches : entry.faction1Matches;
    const enemyWr = friendlyIsF1 ? entry.faction2WinRate : entry.faction1WinRate;

    if (friendlyMatches < 5 || friendlyWr === null || friendlyWr < 55) {
      continue;
    }
    const hasPickEdge =
      enemyMatches < 3 || enemyWr === null || friendlyWr - enemyWr >= 8;
    if (!hasPickEdge) {
      continue;
    }
    const diff = enemyMatches >= 3 && enemyWr !== null ? friendlyWr - enemyWr : friendlyWr - 50;
    const score = friendlyWr + diff + Math.min(friendlyMatches, 20) * 0.25;
    if (score > bestPickScore) {
      bestPickScore = score;
      bestPickIdx = i;
    }
  }

  return entries.map((entry, idx) => {
    let smartHint: 'ban' | 'pick' | null = null;
    if (idx === bestBanIdx) {
      smartHint = 'ban';
    } else if (idx === bestPickIdx) {
      smartHint = 'pick';
    }
    return {
      map: entry.map,
      faction1Matches: entry.faction1Matches,
      faction1WinRate: entry.faction1WinRate,
      faction2Matches: entry.faction2Matches,
      faction2WinRate: entry.faction2WinRate,
      f1MostPlayed: f1Max > 0 && entry.faction1Matches === f1Max,
      f2MostPlayed: f2Max > 0 && entry.faction2Matches === f2Max,
      f1LeastPlayed: f1Max > 0 && f1Min < f1Max && entry.faction1Matches === f1Min,
      f2LeastPlayed: f2Max > 0 && f2Min < f2Max && entry.faction2Matches === f2Min,
      smartHint,
    };
  });
}
