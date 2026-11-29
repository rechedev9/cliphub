import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CS2_LEVEL_THRESHOLDS,
  calculateTeamEloSummary,
  computeHistoryEloDeltas,
  getLevelProgress,
  getSkillLevelForElo,
} from './elo.ts';
import type { FaceitMatchPlayer, FaceitPlayerMatchStatRow } from './types.ts';

function makePlayer(id: string, elo: number): FaceitMatchPlayer {
  return {
    id,
    nickname: id,
    avatar: '',
    country: 'EU',
    gameId: id,
    gameName: id,
    gameSkillLevel: getSkillLevelForElo(elo),
    elo,
  };
}

function makeHistoryRow(matchId: string, elo?: number): FaceitPlayerMatchStatRow {
  return {
    matchId,
    game: 'cs2',
    map: 'de_mirage',
    date: 1700000000000,
    elo,
    won: true,
    kills: 20,
    deaths: 15,
    assists: 4,
    headshots: 10,
    headshotPct: 50,
    krRatio: 0.83,
    kdRatio: 1.33,
    adr: 85,
    rounds: 24,
    score: '13 / 11',
  };
}

test('CS2_LEVEL_THRESHOLDS covers levels 1 through 10 without gaps', () => {
  assert.equal(CS2_LEVEL_THRESHOLDS.length, 10);
  assert.equal(CS2_LEVEL_THRESHOLDS[0]?.level, 1);
  assert.equal(CS2_LEVEL_THRESHOLDS[0]?.minElo, 100);
  assert.equal(CS2_LEVEL_THRESHOLDS[0]?.maxElo, 500);
  assert.equal(CS2_LEVEL_THRESHOLDS[9]?.level, 10);
  assert.equal(CS2_LEVEL_THRESHOLDS[9]?.minElo, 2001);
  assert.equal(CS2_LEVEL_THRESHOLDS[9]?.maxElo, null);
  for (let i = 0; i < CS2_LEVEL_THRESHOLDS.length - 1; i += 1) {
    const current = CS2_LEVEL_THRESHOLDS[i];
    const next = CS2_LEVEL_THRESHOLDS[i + 1];
    assert.ok(current && next);
    assert.equal(current.level, i + 1);
    assert.equal((current.maxElo ?? 0) + 1, next.minElo);
  }
});

test('getSkillLevelForElo maps boundary and invalid Elo values', () => {
  const cases: Array<[number, number]> = [
    [Number.NaN, 1],
    [-100, 1],
    [0, 1],
    [100, 1],
    [500, 1],
    [501, 2],
    [750, 2],
    [751, 3],
    [900, 3],
    [901, 4],
    [1050, 4],
    [1051, 5],
    [1200, 5],
    [1201, 6],
    [1350, 6],
    [1351, 7],
    [1530, 7],
    [1531, 8],
    [1750, 8],
    [1751, 9],
    [2000, 9],
    [2001, 10],
    [3500, 10],
  ];
  for (const [elo, expected] of cases) {
    assert.equal(getSkillLevelForElo(elo), expected);
  }
});

test('getLevelProgress computes progress for levels 1 through 9', () => {
  const lvl1 = getLevelProgress(100);
  assert.equal(lvl1.level, 1);
  assert.equal(lvl1.currentMinElo, 100);
  assert.equal(lvl1.nextLevelElo, 501);
  assert.equal(lvl1.eloNeeded, 401);
  assert.equal(lvl1.progressPct, 0);
  assert.equal(lvl1.isChallenger, false);

  const lvl9 = getLevelProgress(1876);
  assert.equal(lvl9.level, 9);
  assert.equal(lvl9.currentMinElo, 1751);
  assert.equal(lvl9.nextLevelElo, 2001);
  assert.equal(lvl9.nextTargetLabel, 'Lvl 10');
  assert.equal(lvl9.eloNeeded, 125);
  assert.equal(lvl9.progressPct, 50);
  assert.equal(lvl9.isChallenger, false);
});

test('getLevelProgress handles level 10 with and without Challenger cutoff', () => {
  const noCutoff = getLevelProgress(2450, null);
  assert.equal(noCutoff.level, 10);
  assert.equal(noCutoff.currentMinElo, 2001);
  assert.equal(noCutoff.nextLevelElo, null);
  assert.equal(noCutoff.nextTargetLabel, '2001+');
  assert.equal(noCutoff.eloNeeded, 0);
  assert.equal(noCutoff.progressPct, 100);
  assert.equal(noCutoff.isChallenger, false);

  const invalidCutoff = getLevelProgress(2450, 1900);
  assert.equal(invalidCutoff.nextTargetLabel, '2001+');
  assert.equal(invalidCutoff.isChallenger, false);

  const subFloorCutoff = getLevelProgress(2001, 2000.4);
  assert.equal(subFloorCutoff.nextTargetLabel, '2001+');
  assert.equal(subFloorCutoff.isChallenger, false);

  const belowChallenger = getLevelProgress(2600, 3200);
  assert.equal(belowChallenger.level, 10);
  assert.equal(belowChallenger.nextLevelElo, 3200);
  assert.equal(belowChallenger.nextTargetLabel, 'Challenger');
  assert.equal(belowChallenger.eloNeeded, 600);
  assert.equal(belowChallenger.progressPct, 50);
  assert.equal(belowChallenger.isChallenger, false);

  const inChallenger = getLevelProgress(3400, 3200);
  assert.equal(inChallenger.eloNeeded, 0);
  assert.equal(inChallenger.progressPct, 100);
  assert.equal(inChallenger.isChallenger, true);
});

test('getLevelProgress never returns NaN for invalid inputs', () => {
  const invalid = getLevelProgress(Number.NaN, Number.NaN);
  assert.equal(Number.isNaN(invalid.eloNeeded), false);
  assert.equal(Number.isNaN(invalid.progressPct), false);
  assert.equal(invalid.level, 1);
});

test('calculateTeamEloSummary computes balanced, skewed, and empty rosters safely', () => {
  const f1Balanced = [makePlayer('a1', 2000), makePlayer('a2', 2200)];
  const f2Balanced = [makePlayer('b1', 2100), makePlayer('b2', 2100)];
  const equalSummary = calculateTeamEloSummary(f1Balanced, f2Balanced);
  assert.equal(equalSummary.faction1Total, 4200);
  assert.equal(equalSummary.faction1Avg, 2100);
  assert.equal(equalSummary.faction2Total, 4200);
  assert.equal(equalSummary.faction2Avg, 2100);
  assert.equal(equalSummary.faction1WinProb, 0.5);
  assert.equal(equalSummary.faction2WinProb, 0.5);
  assert.equal(equalSummary.faction1WinGain, 25);
  assert.equal(equalSummary.faction1LossDrop, 25);
  assert.equal(equalSummary.faction2WinGain, 25);
  assert.equal(equalSummary.faction2LossDrop, 25);

  const favored = [makePlayer('f1', 2400), makePlayer('f2', 0), makePlayer('f3', Number.NaN)];
  const underdog = [makePlayer('u1', 2000)];
  const skewed = calculateTeamEloSummary(favored, underdog, 50);
  assert.equal(skewed.faction1Total, 2400);
  assert.equal(skewed.faction1Avg, 2400);
  const expectedProb1 = 1 / (1 + 10 ** ((2000 - 2400) / 400));
  assert.ok(Math.abs(skewed.faction1WinProb - expectedProb1) < 1e-9);
  assert.ok(skewed.faction1WinGain < skewed.faction1LossDrop);
  assert.equal(skewed.faction1WinGain, skewed.faction2LossDrop);
  assert.equal(skewed.faction1LossDrop, skewed.faction2WinGain);

  const extreme = calculateTeamEloSummary([makePlayer('x1', 5000)], [makePlayer('y1', 500)], 50);
  assert.equal(extreme.faction1WinGain, 1);
  assert.equal(extreme.faction1LossDrop, 49);

  const empty = calculateTeamEloSummary([], []);
  assert.equal(empty.faction1Total, 0);
  assert.equal(empty.faction1Avg, 0);
  assert.equal(empty.faction1WinProb, 0.5);
  assert.equal(Number.isNaN(empty.faction1WinGain), false);
});

test('computeHistoryEloDeltas computes valid adjacent deltas and ignores gaps or absurd values', () => {
  const rows: FaceitPlayerMatchStatRow[] = [
    makeHistoryRow('m1', 2150),
    makeHistoryRow('m2', 2124),
    makeHistoryRow('m3', undefined),
    makeHistoryRow('m4', 2100),
    makeHistoryRow('m5', 2125),
    makeHistoryRow('m6', 0),
    makeHistoryRow('m7', 2150),
    makeHistoryRow('m8', 500),
  ];

  const deltas = computeHistoryEloDeltas(rows);
  assert.equal(deltas.get('m1'), 26);
  assert.equal(deltas.has('m2'), false);
  assert.equal(deltas.has('m3'), false);
  assert.equal(deltas.get('m4'), -25);
  assert.equal(deltas.has('m5'), false);
  assert.equal(deltas.has('m6'), false);
  assert.equal(deltas.has('m7'), false);
  assert.equal(deltas.has('m8'), false);
});

test('computeHistoryEloDeltas deduplicates BO3 matchIds and rejects ascending dates', () => {
  const bo3Rows: FaceitPlayerMatchStatRow[] = [
    { ...makeHistoryRow('bo3-1', 2150), map: 'de_mirage', date: 3000 },
    { ...makeHistoryRow('bo3-1', undefined), map: 'de_inferno', date: 3000 },
    { ...makeHistoryRow('prev-1', 2125), map: 'de_nuke', date: 2000 },
  ];
  const bo3Deltas = computeHistoryEloDeltas(bo3Rows);
  assert.equal(bo3Deltas.get('bo3-1'), 25);

  const bo3MissingFirstElo: FaceitPlayerMatchStatRow[] = [
    { ...makeHistoryRow('bo3-2', undefined), map: 'de_mirage', date: 3000 },
    { ...makeHistoryRow('bo3-2', 2180), map: 'de_inferno', date: 3000 },
    { ...makeHistoryRow('prev-2', 2155), map: 'de_nuke', date: 2000 },
  ];
  assert.equal(computeHistoryEloDeltas(bo3MissingFirstElo).get('bo3-2'), 25);

  const ascendingRows: FaceitPlayerMatchStatRow[] = [
    { ...makeHistoryRow('old', 2100), date: 1000 },
    { ...makeHistoryRow('new', 2125), date: 2000 },
  ];
  assert.equal(computeHistoryEloDeltas(ascendingRows).size, 0);
});
