import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FaceitClient, normalizeMatchDetails, normalizeUserProfile, parseChallengerCutoff } from './client.ts';

test('FaceitClient retries on 429 and caches successful JSON responses', async () => {
  let calls = 0;
  const sleeps: number[] = [];
  const client = new FaceitClient({
    maxConcurrent: 2,
    maxRetries: 2,
    baseBackoffMs: 50,
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('', { status: 429 });
      }
      return new Response(JSON.stringify({ payload: { id: 'p1', nickname: 'donk', country: 'ru', games: {} } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const first = await client.getUserByNickname('donk');
  const second = await client.getUserByNickname('donk');
  assert.equal(first?.id, 'p1');
  assert.equal(second?.nickname, 'donk');
  assert.equal(calls, 2);
  assert.deepEqual(sleeps, [50]);
});

test('FaceitClient deduplicates concurrent requests for the same URL', async () => {
  let calls = 0;
  const client = new FaceitClient({
    fetchImpl: async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return new Response(JSON.stringify({ payload: { items: [{ elo: 3420 }] } }), { status: 200 });
    },
  });

  const [a, b] = await Promise.all([
    client.getChallengerCutoff('EU'),
    client.getChallengerCutoff('EU'),
  ]);
  assert.equal(a, 3420);
  assert.equal(b, 3420);
  assert.equal(calls, 1);
});

test('normalizers handle FACEIT user, match, and challenger payloads safely', () => {
  const user = normalizeUserProfile({
    payload: {
      id: 'u1',
      nickname: 'm0NESY',
      country: 'ru',
      games: {
        cs2: { region: 'EU', skill_level: 10, faceit_elo: 3900, game_player_id: '76561198000000001' },
      },
    },
  });
  assert.equal(user?.country, 'RU');
  assert.equal(user?.games.cs2?.faceit_elo, 3900);

  const match = normalizeMatchDetails({
    payload: {
      id: 'm1',
      game: 'cs2',
      region: 'EU',
      status: 'VOTING',
      teams: {
        faction1: { id: 'f1', name: 'Team A', leader: 'u1', roster: [{ id: 'u1', nickname: 'm0NESY', elo: 3900, gameSkillLevel: 10, partyId: 'party-1' }] },
        faction2: { id: 'f2', name: 'Team B', leader: 'u2', roster: [] },
      },
    },
  });
  assert.equal(match?.game, 'cs2');
  assert.equal(match?.teams.faction1.roster[0]?.partyId, 'party-1');

  assert.equal(parseChallengerCutoff({ payload: { items: [{ elo: 3150 }] } }), 3150);
  assert.equal(parseChallengerCutoff({ payload: { items: [{ elo: 1500 }] } }), null);
});

test('FaceitClient returns null cleanly on malformed HTML or truncated JSON 200 responses', async () => {
  const client = new FaceitClient({
    fetchImpl: async () =>
      new Response('<!doctype html><html>Cloudflare challenge</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
  });
  const result = await client.getUserByNickname('donk');
  assert.equal(result, null);
});
