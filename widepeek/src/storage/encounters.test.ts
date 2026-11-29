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
