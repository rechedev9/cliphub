import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type {
  FaceitMatchPlayer,
  FaceitPlayerMatchStatRow,
  PlayerRecentSummary,
} from './types.ts';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('.') &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.js') &&
      context.parentURL
    ) {
      const tsUrl = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(tsUrl))) {
        return nextResolve(tsUrl.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  computeTeamMapVetoStats,
  computeTeamRecentStats,
  detectLowMatchesSmurf,
  isFiveVsFiveMode,
  normalizeMapName,
  normalizeMatchStatRow,
  summarizePlayerRecentStats,
} = await import('./stats.ts');

function makeRow(overrides: Partial<FaceitPlayerMatchStatRow>): FaceitPlayerMatchStatRow {
  return {
    matchId: 'm1',
    game: 'cs2',
    map: 'de_mirage',
    date: 1700000000000,
    won: true,
    kills: 20,
    deaths: 10,
    assists: 5,
    headshots: 10,
    headshotPct: 50,
    krRatio: 1.0,
    kdRatio: 2.0,
    adr: 100,
    rounds: 20,
    score: '13 / 7',
    ...overrides,
  };
}

function makePlayer(overrides: Partial<FaceitMatchPlayer>): FaceitMatchPlayer {
  return {
    id: 'p1',
    nickname: 'PlayerOne',
    avatar: '',
    country: 'de',
    gameId: 'steam-1',
    gameName: 'PlayerOne',
    gameSkillLevel: 8,
    elo: 1700,
    ...overrides,
  };
}

function makeSummaryWithMap(
  playerId: string,
  mapStatsInput: Array<{ map: string; matches: number; wins: number }>,
): PlayerRecentSummary {
  const mapStats: PlayerRecentSummary['mapStats'] = {};
  let totalMatchesCount = 0;
  let totalWins = 0;
  for (const item of mapStatsInput) {
    totalMatchesCount += item.matches;
    totalWins += item.wins;
    mapStats[item.map] = {
      map: item.map,
      matches: item.matches,
      wins: item.wins,
      winRate: item.matches > 0 ? Math.round((item.wins / item.matches) * 10000) / 100 : 0,
      kdRatio: 1.1,
      adr: 80,
      hsPct: 50,
    };
  }
  return {
    playerId,
    matchesCount: totalMatchesCount,
    totalMatches: totalMatchesCount,
    winRate: totalMatchesCount > 0 ? Math.round((totalWins / totalMatchesCount) * 10000) / 100 : 0,
    avgKills: 18,
    avgDeaths: 15,
    avgAssists: 4,
    kdRatio: 1.2,
    krRatio: 0.8,
    hsPct: 50,
    adr: 80,
    streakType: null,
    streakCount: 0,
    recentResults: [],
    mapStats,
    lastMatchEloDelta: null,
    isLowMatchesSmurf: false,
  };
}

test('isFiveVsFiveMode accepts empty/5v5 modes and rejects non-5v5 modes', () => {
  assert.equal(isFiveVsFiveMode(undefined), true);
  assert.equal(isFiveVsFiveMode(''), true);
  assert.equal(isFiveVsFiveMode('   '), true);
  assert.equal(isFiveVsFiveMode('5v5'), true);
  assert.equal(isFiveVsFiveMode('CS2 5V5 Ranked'), true);
  assert.equal(isFiveVsFiveMode('cs2_matchmaking'), true);
  assert.equal(isFiveVsFiveMode('claim_cup'), true);

  assert.equal(isFiveVsFiveMode('1v1'), false);
  assert.equal(isFiveVsFiveMode('2v2'), false);
  assert.equal(isFiveVsFiveMode('Wingman'), false);
  assert.equal(isFiveVsFiveMode('AIM_DUELS'), false);
  assert.equal(isFiveVsFiveMode('hub_1v1'), false);
  assert.equal(isFiveVsFiveMode('3v3'), false);
  assert.equal(isFiveVsFiveMode('4v4'), false);
  assert.equal(isFiveVsFiveMode('1on1'), false);
  assert.equal(isFiveVsFiveMode('retake_hub'), false);
});

test('normalizeMapName normalizes display and internal CS2 map names', () => {
  assert.equal(normalizeMapName('Mirage'), 'de_mirage');
  assert.equal(normalizeMapName('de_mirage'), 'de_mirage');
  assert.equal(normalizeMapName('  DE_INFERNO '), 'de_inferno');
  assert.equal(normalizeMapName('Dust 2'), 'de_dust2');
  assert.equal(normalizeMapName('dust2'), 'de_dust2');
  assert.equal(normalizeMapName('cs_office'), 'cs_office');
  assert.equal(normalizeMapName('   '), '');
});

test('normalizeMatchStatRow parses FACEIT stats/v1 raw payloads, gameMode, and ADR fallbacks', () => {
  const row = normalizeMatchStatRow({
    matchId: 'match-1',
    competitionId: 'comp-1',
    game: 'CS2',
    gameMode: '5v5',
    i1: 'Mirage',
    i10: '1',
    i6: '24',
    i8: '12',
    i7: '6',
    i13: '12',
    c4: '50',
    c3: '1.0',
    c2: '2.0',
    c10: '104.5',
    i12: '24',
    i18: '13 / 11',
    elo: '2150',
    date: 1700000000000,
    teamId: 'team-1',
  });

  assert.ok(row);
  assert.equal(row.matchId, 'match-1');
  assert.equal(row.game, 'cs2');
  assert.equal(row.gameMode, '5v5');
  assert.equal(row.map, 'de_mirage');
  assert.equal(row.won, true);
  assert.equal(row.kills, 24);
  assert.equal(row.deaths, 12);
  assert.equal(row.assists, 6);
  assert.equal(row.headshots, 12);
  assert.equal(row.headshotPct, 50);
  assert.equal(row.krRatio, 1.0);
  assert.equal(row.kdRatio, 2.0);
  assert.equal(row.adr, 104.5);
  assert.equal(row.rounds, 24);
  assert.equal(row.score, '13 / 11');
  assert.equal(row.elo, 2150);
  assert.equal(row.teamId, 'team-1');

  const withSnakeGameMode = normalizeMatchStatRow({
    matchId: 'match-gm-1',
    game_mode: 'wingman',
    competitionId: '5v5',
  });
  assert.ok(withSnakeGameMode);
  assert.equal(withSnakeGameMode.gameMode, 'wingman');

  const withCompetitionFallback = normalizeMatchStatRow({
    matchId: 'match-gm-2',
    competitionId: 'hub_1v1',
  });
  assert.ok(withCompetitionFallback);
  assert.equal(withCompetitionFallback.gameMode, 'hub_1v1');

  const withUpperAdr = normalizeMatchStatRow({
    matchId: 'match-2',
    i1: 'de_nuke',
    i10: '0',
    ADR: '88.2',
  });
  assert.ok(withUpperAdr);
  assert.equal(withUpperAdr.won, false);
  assert.equal(withUpperAdr.adr, 88.2);
  assert.equal(withUpperAdr.gameMode, undefined);

  const withDamageFallback = normalizeMatchStatRow({
    matchId: 'match-3',
    i1: 'Ancient',
    i6: '15',
    i8: '0',
    i13: '5',
    i19: '1800',
    i12: '20',
  });
  assert.ok(withDamageFallback);
  assert.equal(withDamageFallback.adr, 90);
  assert.equal(withDamageFallback.kdRatio, 15);
  assert.equal(withDamageFallback.krRatio, 0.75);
  assert.equal(withDamageFallback.headshotPct, 33.33);

  const zeroRounds = normalizeMatchStatRow({
    matchId: 'match-4',
    i19: '1200',
    i12: '0',
  });
  assert.ok(zeroRounds);
  assert.equal(zeroRounds.adr, 0);
  assert.equal(zeroRounds.krRatio, 0);

  assert.equal(normalizeMatchStatRow({ i1: 'de_mirage' }), null);

  const formattedStrings = normalizeMatchStatRow({
    matchId: 'match-fmt',
    i1: 'Mirage',
    i6: '20',
    i8: '10',
    i12: '20',
    i19: '1,800',
    c4: '54%',
    elo: '2,150',
  });
  assert.ok(formattedStrings);
  assert.equal(formattedStrings.headshotPct, 54);
  assert.equal(formattedStrings.adr, 90);
  assert.equal(formattedStrings.elo, 2150);
});

test('detectLowMatchesSmurf identifies low-match smurfs conservatively without false positives', () => {
  assert.equal(detectLowMatchesSmurf(null, 80, 1.8, 2500), false);
  assert.equal(detectLowMatchesSmurf(0, 80, 1.8, 2500), false);
  assert.equal(detectLowMatchesSmurf(-5, 80, 1.8, 2500), false);
  assert.equal(detectLowMatchesSmurf(Number.NaN, 80, 1.8, 2500), false);

  assert.equal(detectLowMatchesSmurf(180, 62, 1.25, 1400), true);
  assert.equal(detectLowMatchesSmurf(90, 70, 1.45, 1200), true);
  assert.equal(detectLowMatchesSmurf(181, 70, 1.6, 1700), false);
  assert.equal(detectLowMatchesSmurf(150, 61.9, 1.5, 1500), false);
  assert.equal(detectLowMatchesSmurf(150, 68, 1.24, 1500), false);

  assert.equal(detectLowMatchesSmurf(100, 55, 1.05, 1800), true);
  assert.equal(detectLowMatchesSmurf(45, 58, 1.1, 2100), true);
  assert.equal(detectLowMatchesSmurf(101, 58, 1.1, 2100), false);
  assert.equal(detectLowMatchesSmurf(80, 55, 1.1, 1799), false);
  assert.equal(detectLowMatchesSmurf(80, 54.9, 1.1, 2200), false);
  assert.equal(detectLowMatchesSmurf(5, 100, 2.0, 1200), false);
  assert.equal(detectLowMatchesSmurf(50, 100, 2.0, 2200, 2), false);
  assert.equal(detectLowMatchesSmurf(50, 70, 1.4, 2200, 3), true);
});

test('summarizePlayerRecentStats aggregates window, avgDeaths/avgAssists, 5v5 filtering, and smurf flag', () => {
  const empty = summarizePlayerRecentStats('p1', [], 30, { totalMatches: 40, elo: 2000 });
  assert.equal(empty.matchesCount, 0);
  assert.equal(empty.totalMatches, 40);
  assert.equal(empty.avgKills, 0);
  assert.equal(empty.avgDeaths, 0);
  assert.equal(empty.avgAssists, 0);
  assert.equal(empty.streakType, null);
  assert.equal(empty.streakCount, 0);
  assert.equal(empty.lastMatchEloDelta, null);
  assert.equal(empty.isLowMatchesSmurf, false);

  const rows: FaceitPlayerMatchStatRow[] = [
    makeRow({ matchId: 'm1', map: 'Mirage', gameMode: '5v5', won: true, kills: 25, deaths: 10, assists: 7, headshots: 15, adr: 110, rounds: 20, elo: 2050 }),
    makeRow({ matchId: 'm1-aim', map: 'Aim Map', gameMode: '1v1', won: false, kills: 5, deaths: 16, assists: 0 }),
    makeRow({ matchId: 'm2', map: 'de_mirage', gameMode: '5v5', won: true, kills: 15, deaths: 10, assists: 5, headshots: 5, adr: 90, rounds: 20, elo: 2025 }),
    makeRow({ matchId: 'm2-wing', map: 'de_inferno', gameMode: 'Wingman 2v2', won: false, kills: 2, deaths: 9, assists: 1 }),
    makeRow({ matchId: 'm3', map: 'Inferno', won: false, kills: 10, deaths: 20, assists: 3, headshots: 5, adr: 70, rounds: 20, elo: 2000 }),
    makeRow({ matchId: 'm4', map: 'Nuke', won: false, kills: 30, deaths: 10, assists: 8, headshots: 15, adr: 120, rounds: 20, elo: 2025 }),
  ];

  const summary = summarizePlayerRecentStats('p1', rows, 3, { totalMatches: 75, elo: 2050 });
  assert.equal(summary.playerId, 'p1');
  assert.equal(summary.matchesCount, 3);
  assert.equal(summary.totalMatches, 75);
  assert.equal(summary.winRate, 66.67);
  assert.equal(summary.avgKills, 16.67);
  assert.equal(summary.avgDeaths, 13.33);
  assert.equal(summary.avgAssists, 5);
  assert.equal(summary.kdRatio, 1.25);
  assert.equal(summary.krRatio, 0.83);
  assert.equal(summary.hsPct, 50);
  assert.equal(summary.adr, 90);
  assert.equal(summary.streakType, 'W');
  assert.equal(summary.streakCount, 2);
  assert.deepEqual(summary.recentResults, [true, true, false]);
  assert.equal(summary.lastMatchEloDelta, 25);
  assert.equal(summary.isLowMatchesSmurf, true);

  const mirage = summary.mapStats['de_mirage'];
  assert.ok(mirage);
  assert.equal(mirage.matches, 2);
  assert.equal(mirage.wins, 2);
  assert.equal(mirage.winRate, 100);
  assert.equal(mirage.kdRatio, 2);
  assert.equal(mirage.adr, 100);
  assert.equal(summary.mapStats['de_nuke'], undefined);

  const includingNon5v5 = summarizePlayerRecentStats('p1', rows, 4, { only5v5: false });
  assert.equal(includingNon5v5.matchesCount, 4);
  assert.deepEqual(includingNon5v5.recentResults, [true, false, true, false]);

  const onlyWingmanFallback = summarizePlayerRecentStats('p1', [
    makeRow({ matchId: 'w1', gameMode: '2v2', kills: 12, deaths: 6, assists: 2 }),
  ]);
  assert.equal(onlyWingmanFallback.matchesCount, 1);
  assert.equal(onlyWingmanFallback.avgKills, 12);
  assert.equal(onlyWingmanFallback.avgDeaths, 6);
  assert.equal(onlyWingmanFallback.avgAssists, 2);

  const singleStreak = summarizePlayerRecentStats('p1', [
    makeRow({ matchId: 's1', won: false }),
    makeRow({ matchId: 's2', won: true }),
    makeRow({ matchId: 's3', won: true }),
  ]);
  assert.equal(singleStreak.streakType, null);
  assert.equal(singleStreak.streakCount, 0);
  assert.equal(singleStreak.totalMatches, null);
  assert.equal(singleStreak.isLowMatchesSmurf, false);
});

test('computeTeamRecentStats computes averages across active players and never returns NaN', () => {
  const emptyTeam = computeTeamRecentStats([], new Map());
  assert.deepEqual(emptyTeam, {
    avgWinRate: 0,
    avgKd: 0,
    avgKr: 0,
    avgAdr: 0,
    totalMatches: 0,
    avgSkillLevel: 0,
  });

  const roster: FaceitMatchPlayer[] = [
    makePlayer({ id: 'p1', gameSkillLevel: 10 }),
    makePlayer({ id: 'p2', gameSkillLevel: 8 }),
    makePlayer({ id: 'p3', gameSkillLevel: 7 }),
    makePlayer({ id: 'p4', gameSkillLevel: 0 }),
  ];

  const s1: PlayerRecentSummary = {
    ...summarizePlayerRecentStats('p1', [makeRow({ matchId: 'a1', won: true, kills: 20, deaths: 10, rounds: 20, adr: 100 })], 30, { totalMatches: 400 }),
  };
  const s2: PlayerRecentSummary = {
    ...summarizePlayerRecentStats('p2', [makeRow({ matchId: 'b1', won: false, kills: 10, deaths: 10, rounds: 20, adr: 60 })], 30, { totalMatches: 150 }),
  };
  const s3ZeroMatches = summarizePlayerRecentStats('p3', [], 30, { totalMatches: 25 });

  const summaries = new Map<string, PlayerRecentSummary>([
    ['p1', s1],
    ['p2', s2],
    ['p3', s3ZeroMatches],
  ]);

  const teamStats = computeTeamRecentStats(roster, summaries);
  assert.deepEqual(teamStats, {
    avgWinRate: 50,
    avgKd: 1.5,
    avgKr: 0.75,
    avgAdr: 80,
    totalMatches: 575,
    avgSkillLevel: 8,
  });
});

test('computeTeamMapVetoStats aggregates win rates, most/least played, and smartHint ban/pick', () => {
  const f1Player1: PlayerRecentSummary = summarizePlayerRecentStats('a1', [
    makeRow({ matchId: '1', map: 'de_mirage', won: true }),
    makeRow({ matchId: '2', map: 'de_mirage', won: true }),
    makeRow({ matchId: '3', map: 'de_mirage', won: false }),
  ]);
  const f1Player2: PlayerRecentSummary = summarizePlayerRecentStats('a2', [
    makeRow({ matchId: '4', map: 'de_mirage', won: false }),
    makeRow({ matchId: '5', map: 'de_inferno', won: true }),
  ]);
  const f2Player1: PlayerRecentSummary = summarizePlayerRecentStats('b1', [
    makeRow({ matchId: '6', map: 'de_inferno', won: false }),
  ]);

  const veto = computeTeamMapVetoStats(
    [f1Player1, f1Player2],
    [f2Player1],
    ['Mirage', 'de_inferno', 'de_nuke'],
  );

  assert.equal(veto.length, 3);
  assert.deepEqual(veto[0], {
    map: 'de_mirage',
    faction1Matches: 4,
    faction1WinRate: 50,
    faction2Matches: 0,
    faction2WinRate: null,
    f1MostPlayed: true,
    f2MostPlayed: false,
    f1LeastPlayed: false,
    f2LeastPlayed: true,
    smartHint: null,
  });
  assert.deepEqual(veto[1], {
    map: 'de_inferno',
    faction1Matches: 1,
    faction1WinRate: 100,
    faction2Matches: 1,
    faction2WinRate: 0,
    f1MostPlayed: false,
    f2MostPlayed: true,
    f1LeastPlayed: false,
    f2LeastPlayed: false,
    smartHint: null,
  });
  assert.deepEqual(veto[2], {
    map: 'de_nuke',
    faction1Matches: 0,
    faction1WinRate: null,
    faction2Matches: 0,
    faction2WinRate: null,
    f1MostPlayed: false,
    f2MostPlayed: false,
    f1LeastPlayed: true,
    f2LeastPlayed: true,
    smartHint: null,
  });

  const allEmpty = computeTeamMapVetoStats([], [], ['de_mirage', 'de_nuke']);
  assert.equal(allEmpty[0].f1MostPlayed, false);
  assert.equal(allEmpty[0].f1LeastPlayed, false);
  assert.equal(allEmpty[0].f2MostPlayed, false);
  assert.equal(allEmpty[0].f2LeastPlayed, false);

  const f1Smart = makeSummaryWithMap('f1', [
    { map: 'de_mirage', matches: 10, wins: 7 },
    { map: 'de_inferno', matches: 8, wins: 5 },
    { map: 'de_nuke', matches: 2, wins: 1 },
    { map: 'de_ancient', matches: 6, wins: 2 },
  ]);
  const f2Smart = makeSummaryWithMap('f2', [
    { map: 'de_mirage', matches: 8, wins: 4 },
    { map: 'de_inferno', matches: 6, wins: 3 },
    { map: 'de_nuke', matches: 10, wins: 7 },
    { map: 'de_ancient', matches: 12, wins: 9 },
  ]);

  const defaultUserVeto = computeTeamMapVetoStats(
    [f1Smart],
    [f2Smart],
    ['de_mirage', 'de_inferno', 'de_nuke', 'de_ancient'],
    null,
  );
  assert.equal(defaultUserVeto[0].smartHint, 'pick');
  assert.equal(defaultUserVeto[1].smartHint, null);
  assert.equal(defaultUserVeto[2].smartHint, null);
  assert.equal(defaultUserVeto[3].smartHint, 'ban');

  const f2UserVeto = computeTeamMapVetoStats(
    [f1Smart],
    [f2Smart],
    ['de_mirage', 'de_inferno', 'de_nuke', 'de_ancient'],
    'faction2',
  );
  assert.equal(f2UserVeto[0].smartHint, 'ban');
  assert.equal(f2UserVeto[3].smartHint, 'pick');

  const unplayedEnemyPick = computeTeamMapVetoStats(
    [makeSummaryWithMap('f1', [{ map: 'de_nuke', matches: 12, wins: 9 }])],
    [makeSummaryWithMap('f2', [])],
    ['Nuke', 'de_nuke'],
    'faction1',
  );
  assert.equal(unplayedEnemyPick.length, 1);
  assert.equal(unplayedEnemyPick[0]?.smartHint, 'pick');
});

test('summarizePlayerRecentStats avoids HS% dilution on mixed rows and picks latest valid Elo', () => {
  const summary = summarizePlayerRecentStats(
    'p-mix',
    [
      makeRow({ matchId: 'm1', map: 'de_mirage', kills: 20, headshots: 10, headshotPct: 50, elo: undefined }),
      makeRow({ matchId: 'm2', map: 'de_mirage', kills: 20, headshots: 0, headshotPct: 60, elo: 2000 }),
      makeRow({ matchId: 'm3', map: 'de_inferno', kills: 20, headshots: 12, headshotPct: 60, elo: 1975 }),
    ],
    30,
    { totalMatches: 50 },
  );
  assert.equal(summary.hsPct, 56.67);
  assert.equal(summary.mapStats['de_mirage']?.hsPct, 55);
  assert.equal(summary.isLowMatchesSmurf, true);
});
