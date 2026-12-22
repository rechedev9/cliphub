import test from 'node:test';
import assert from 'node:assert/strict';
import { roundsSummary, toggleRound } from './full-demo-rounds.ts';

const ALL = [1, 2, 3];

test('choosing rounds keeps them in order, and no round or every round means the whole match', () => {
  assert.deepEqual(toggleRound({ chosen: [3], round: 1, all: ALL }), [1, 3]);
  assert.equal(toggleRound({ chosen: [2], round: 2, all: ALL }), null);
  assert.equal(toggleRound({ chosen: [1, 2], round: 3, all: ALL }), null);
  assert.deepEqual(toggleRound({ chosen: [3, 5], round: 3, all: [] }), [5]);
  assert.equal(roundsSummary([]), 'Todas las rondas');
  assert.equal(roundsSummary([2]), 'Ronda 2');
});
