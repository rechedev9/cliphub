import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FaceitMatchDetails, FaceitPlayerMatchStatRow } from '../faceit/types.ts';
import { MemoryWidepeekDb } from './db.ts';
import { EncountersIndexer } from './encounters.ts';

function makeMatch(id: string, teammates: string[], opponents: string[]): FaceitMatchDetails {
  return {
    id,
    game: 'cs2',
    region: 'EU',
    status: 'FINISHED',
    teams: {
      faction1: {
        id: 'f1',
        name: 'Team 1',
        leader: teammates[0] ?? 'me',
        roster: teammates.map((pid) => ({
          id: pid,
          nickname: pid,
          avatar: '',
          country: 'ES',
          gameId: '',
          gameName: pid,
          gameSkillLevel: 10,
          elo: 2100,
        })),
      },
      faction2: {
        id: 'f2',
        name: 'Team 2',
        leader: opponents[0] ?? 'e1',
        roster: opponents.map((pid) => ({
          id: pid,
          nickname: pid,
          avatar: '',
          country: 'DE',
          gameId: '',
          gameName: pid,
          gameSkillLevel: 10,
          elo: 2100,
        })),
      },
    },
  };
}

function makeHistoryRow(matchId: string, date: number, won: boolean, map: string): FaceitPlayerMatchStatRow {
  return {
    matchId,
    game: 'cs2',
    map,
    date,
    won,
    kills: 20,
    deaths: 15,
    assists: 4,
    headshots: 10,
    headshotPct: 50,
    krRatio: 0.85,
    kdRatio: 1.33,
    adr: 86,
    rounds: 24,
    score: won ? '13 / 11' : '9 / 13',
  };
}

test('EncountersIndexer indexes incrementally and reports teammate and opponent encounters', async () => {
  const db = new MemoryWidepeekDb();
  let detailsCalls = 0;
  const matches: Record<string, FaceitMatchDetails> = {
    m1: makeMatch('m1', ['me', 'p_ally'], ['p_enemy']),
    m2: makeMatch('m2', ['me', 'p_enemy'], ['p_ally']),
  };
  const history = [
    makeHistoryRow('m2', 2000, true, 'de_mirage'),
    makeHistoryRow('m1', 1000, false, 'de_inferno'),
  ];

  const indexer = new EncountersIndexer(db, {
    getPlayerHistory: async (_id, _size, page) => (page === 0 ? history : []),
    getMatchDetails: async (matchId) => {
      detailsCalls += 1;
      return matches[matchId] ?? null;
    },
  });

  const firstStatus = await indexer.syncForUser('me', 100, true);
  assert.equal(firstStatus.indexedMatches, 2);
  assert.equal(detailsCalls, 2);

  await indexer.syncForUser('me', 100, true);
  assert.equal(detailsCalls, 2);

  const lobby = await indexer.lookupLobby('me', ['p_ally', 'p_enemy', 'p_stranger'], 100);
  assert.equal(lobby.p_ally?.total, 2);
  assert.equal(lobby.p_ally?.asTeammate, 1);
  assert.equal(lobby.p_ally?.asOpponent, 1);
  assert.equal(lobby.p_ally?.winsWith, 0);
  assert.equal(lobby.p_ally?.winsAgainst, 1);
  assert.equal(lobby.p_enemy?.total, 2);
  assert.equal(lobby.p_stranger, undefined);
});

test('EncountersIndexer chains differing sync params, paginates mixed pages, and preserves partial progress', async () => {
  const db = new MemoryWidepeekDb();
  const page0Rows = Array.from({ length: 40 }, (_, i) =>
    makeHistoryRow(`m-p0-${i}`, 5000 - i, i % 2 === 0, 'de_mirage'),
  );
  const page1Rows = [
    makeHistoryRow('m-p1-0', 4000, true, 'de_nuke'),
    makeHistoryRow('m-cancelled', 3999, false, 'de_nuke'),
  ];

  let failPage1 = false;
  let releaseFirstSync: () => void = () => {};
  let firstSyncGate = new Promise<void>((resolve) => {
    releaseFirstSync = resolve;
  });

  const indexer = new EncountersIndexer(db, {
    getPlayerHistory: async (userId, _size, page) => {
      if (userId === 'u1' && page === 0) {
        await firstSyncGate;
      }
      if (page === 0) return page0Rows;
      if (page === 1) {
        if (failPage1) {
          throw new Error('page 1 timeout');
        }
        return page1Rows;
      }
      return [];
    },
    getMatchDetails: async (matchId) => {
      if (matchId === 'm-cancelled') {
        return {
          ...makeMatch(matchId, ['u1', 'u2'], ['e1']),
          status: 'CANCELLED',
        };
      }
      return makeMatch(matchId, ['u1', 'u2'], ['e1']);
    },
  });

  const pFirst = indexer.syncForUser('u1', 30, false);
  const pSecond = indexer.syncForUser('u1', 60, true);
  releaseFirstSync();
  firstSyncGate = Promise.resolve();

  const [firstRes, secondRes] = await Promise.all([pFirst, pSecond]);
  assert.equal(firstRes.targetMatches, 30);
  assert.equal(secondRes.targetMatches, 60);
  assert.equal(secondRes.indexedMatches, 41);
  assert.equal(secondRes.syncing, false);
  assert.ok(secondRes.lastSyncedAt !== null);

  await db.clearUserEncounters('u1');
  failPage1 = true;
  const partial = await indexer.syncForUser('u1', 90, true);
  assert.equal(partial.indexedMatches, 40);
  assert.equal(partial.lastSyncedAt, null);
  assert.equal(partial.syncing, false);
});

test('EncountersIndexer survives DB errors without leaving syncing stuck', async () => {
  const brokenDb = new MemoryWidepeekDb();
  brokenDb.getIndexedMatchIds = async () => {
    throw new Error('IDB failed');
  };
  brokenDb.countIndexedMatches = async () => {
    throw new Error('IDB failed');
  };

  const indexer = new EncountersIndexer(brokenDb, {
    getPlayerHistory: async () => [],
    getMatchDetails: async () => null,
  });

  const status = await indexer.syncForUser('u1', 100, true);
  assert.equal(status.syncing, false);
  assert.equal(status.lastSyncedAt, null);
});
