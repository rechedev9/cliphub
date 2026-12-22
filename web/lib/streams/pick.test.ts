import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StreamPlay } from '../api/streams.ts';
import { pickCards, untouchedPicks, withInitialPicks } from './pick.ts';

function play(id: string, score: number, start: number): StreamPlay {
  return { id, label: id, score, start_seconds: start, end_seconds: start + 10, kill_seconds: [start + 2] };
}

function ids(): () => string {
  let n = 0;
  return () => `c${(n += 1)}`;
}

test('the three best plays start chosen, skipping one that overlaps a better one', () => {
  const plays = [play('low', 10, 0), play('ace', 90, 100), play('clash', 80, 105), play('four', 70, 200), play('two', 40, 300)];
  assert.deepEqual(
    withInitialPicks(plays, ids()).map((clip) => clip.title),
    ['ace', 'four', 'two'],
  );
});

test('best plays come first and a hand-marked moment still shows as chosen', () => {
  const cards = pickCards([play('two', 40, 0), play('ace', 90, 100)], [{ id: 'hand', start_seconds: 50, end_seconds: 60 }]);
  assert.deepEqual(
    cards.map((card) => [card.id, card.covering.length]),
    [
      ['ace', 0],
      ['two', 0],
      ['hand', 1],
    ],
  );
});

test('a moment with moved edges is not removed without an undo', () => {
  const [card] = pickCards([play('ace', 90, 100)], [{ id: 'c', start_seconds: 98, end_seconds: 110 }]);
  assert.equal(untouchedPicks(card), false);
});
