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

test('normalizeMatchDetails enforces https: on demoUrls and drops http/javascript schemes', () => {
  const match = normalizeMatchDetails({
    payload: {
      id: 'm-demo',
      game: 'cs2',
      status: 'FINISHED',
      demoURLs: [
        'http://cdn.faceit.com/insecure.dem.gz',
        'javascript:alert(1)',
        'http:malformed',
        'https://demos-europe-west2.faceit-cdn.net/cs2/demo.dem.zst',
      ],
      teams: { faction1: {}, faction2: {} },
    },
  });
  assert.deepEqual(match?.demoUrls, ['https://demos-europe-west2.faceit-cdn.net/cs2/demo.dem.zst']);
});

test('FaceitClient does not cache 200 JSON error envelopes or unvalidated responses', async () => {
  let calls = 0;
  const client = new FaceitClient({
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ errors: [{ message: 'temporary failure' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ payload: { id: 'u2', nickname: 'zywoo', games: {} } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const first = await client.getUserByNickname('zywoo');
  const second = await client.getUserByNickname('zywoo');
  assert.equal(first, null);
  assert.equal(second?.id, 'u2');
  assert.equal(calls, 2);
});

test('FaceitClient bypassCache skips inFlight reuse and fetches fresh match details', async () => {
  let calls = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const client = new FaceitClient({
    maxConcurrent: 2,
    fetchImpl: async () => {
      calls += 1;
      const callNum = calls;
      if (callNum === 1) {
        await firstGate;
        return new Response(JSON.stringify({ payload: { id: 'm1', game: 'cs2', status: 'VOTING', teams: {} } }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ payload: { id: 'm1', game: 'cs2', status: 'READY', teams: {} } }), {
        status: 200,
      });
    },
  });

  const pendingFirst = client.getMatchDetails('m1', false);
  const bypassSecond = await client.getMatchDetails('m1', true);
  releaseFirst();
  const firstResult = await pendingFirst;

  assert.equal(calls, 2);
  assert.equal(firstResult?.status, 'VOTING');
  assert.equal(bypassSecond?.status, 'READY');
});

test('FaceitClient releases concurrency slot during retry backoff sleep and prunes cache', async () => {
  let calls = 0;
  let resumeSleep!: () => void;
  const sleepGate = new Promise<void>((resolve) => {
    resumeSleep = resolve;
  });
  let firstSleeping!: () => void;
  const firstHitSleep = new Promise<void>((resolve) => {
    firstSleeping = resolve;
  });

  const client = new FaceitClient({
    maxConcurrent: 1,
    maxRetries: 1,
    baseBackoffMs: 100,
    maxCacheEntries: 1,
    sleepImpl: async () => {
      firstSleeping();
      await sleepGate;
    },
    fetchImpl: async (input) => {
      calls += 1;
      const url = String(input);
      if (url.includes('first') && calls === 1) {
        return new Response('', { status: 429 });
      }
      const nick = url.includes('first') ? 'first' : 'second';
      return new Response(JSON.stringify({ payload: { id: nick, nickname: nick, games: {} } }), {
        status: 200,
      });
    },
  });

  const firstPromise = client.getUserByNickname('first');
  await firstHitSleep;
  const secondResult = await client.getUserByNickname('second');
  assert.equal(secondResult?.id, 'second');

  resumeSleep();
  const firstResult = await firstPromise;
  assert.equal(firstResult?.id, 'first');

  const secondAgain = await client.getUserByNickname('second');
  assert.equal(secondAgain?.id, 'second');
  assert.equal(calls, 4);
});
