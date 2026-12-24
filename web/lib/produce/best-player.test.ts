import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestByJugadas } from './best-player.ts';

const player = (steamId: string, more: { kills?: number; rounds2k?: number; rounds5k?: number } = {}) => ({
  steamId,
  kills: 0,
  ...more,
});

test('the recommended player is the one with the best jugadas, whatever order the roster arrives in', () => {
  const roster = [player('c', { kills: 30, rounds2k: 3 }), player('a', { kills: 12, rounds5k: 1 }), player('b', { kills: 9 })];
  assert.equal(bestByJugadas(roster)?.steamId, 'a');
  assert.equal(bestByJugadas([...roster].reverse())?.steamId, 'a');
});

test('without multikills the player with most kills is recommended', () => {
  assert.equal(bestByJugadas([player('a', { kills: 2 }), player('b', { kills: 7 })])?.steamId, 'b');
});
