import assert from 'node:assert/strict';
import test from 'node:test';
import { parseJobReplayQuery, parseReplayRefs, playReplayHref, replayHref } from './replay-link.ts';

const A = '11111111-1111-4111-8111-111111111111';

test('replay links round-trip their rounds and drop malformed ones', () => {
  const href = replayHref([{ matchId: A, round: 3 }, { matchId: A, round: 9, tick: 4100.4 }], 'Clutches');
  const query = new URLSearchParams(href.split('?')[1]);
  query.append('r', 'nope:1');
  query.append('r', `${A}:0`);
  assert.deepEqual(parseReplayRefs(query), [{ matchId: A, round: 3 }, { matchId: A, round: 9, tick: 4100 }]);
  assert.equal(query.get('t'), 'Clutches');
});

test('playReplayHref and parseJobReplayQuery round-trip job replay params', () => {
  const steamId = '76561198000000001';
  const href = playReplayHref({
    matchId: A,
    round: 7,
    tickStart: 12000,
    tickEnd: 13400,
    focusSteamId: steamId,
  });
  const query = new URLSearchParams(href.split('?')[1]);
  assert.deepEqual(parseJobReplayQuery(query), {
    jobId: A,
    round: 7,
    fromTick: 12000,
    toTick: 13400,
    steamId,
  });
  const alt = new URLSearchParams({ jobId: A, round: '4', fromTick: '500', toTick: '900', player: steamId });
  assert.deepEqual(parseJobReplayQuery(alt), {
    jobId: A,
    round: 4,
    fromTick: 500,
    toTick: 900,
    steamId,
  });
  assert.equal(parseJobReplayQuery(new URLSearchParams({ jobId: 'bad', round: '1' })), null);
});
