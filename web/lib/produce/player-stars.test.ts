import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jugadaReason, rankByJugadas } from './player-stars.ts';

const player = (steamId: string, more: { kills?: number; rounds2k?: number; rounds3k?: number; rounds4k?: number; rounds5k?: number } = {}) => ({
  steamId,
  kills: 0,
  ...more,
});

test('the same match gives the same order and stars whatever order the roster arrives in', () => {
  const roster = [
    player('c', { kills: 10, rounds2k: 3 }),
    player('a', { kills: 20, rounds5k: 1 }),
    player('d', { kills: 9 }),
    player('b', { kills: 10, rounds2k: 3 }),
  ];
  const ranked = rankByJugadas(roster);
  assert.deepEqual(ranked, rankByJugadas([...roster].reverse()));
  assert.deepEqual(
    ranked.map(({ player: p, stars }) => [p.steamId, stars]),
    [['a', 3], ['b', 1], ['c', 1], ['d', 1]],
  );
});

test('the best player has three stars even in a match without multikills', () => {
  const ranked = rankByJugadas([player('a', { kills: 2 }), player('b', { kills: 7 })]);
  assert.deepEqual(
    ranked.map(({ player: p, stars }) => [p.steamId, stars]),
    [['b', 3], ['a', 1]],
  );
});

test('the reason names the biggest jugada of the player', () => {
  assert.equal(jugadaReason(player('a', { rounds5k: 1, rounds4k: 2 })), 'Hizo un ace');
  assert.equal(jugadaReason(player('a', { rounds3k: 2 })), 'Rondas de 3 kills: 2');
  assert.equal(jugadaReason(player('a', { kills: 12 })), 'Kills en la partida: 12');
  assert.equal(jugadaReason(player('a', { kills: 40 }), true), 'Kills en la serie: 40');
});
