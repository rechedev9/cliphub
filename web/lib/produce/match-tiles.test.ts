import test from 'node:test';
import assert from 'node:assert/strict';
import type { StudioDraftEntry } from '../studio-query/drafts.ts';
import { draftsByRow, MATCH_TILE, tileFailure, tilesThatFit, tileWindow } from './match-tiles.ts';

test('the add tile always keeps a slot on the screen, however many matches there are', () => {
  const slots = tilesThatFit({ width: 780, height: 620 });
  for (const total of [0, slots - 1, slots, 200]) {
    const { shown } = tileWindow({ total, slots, expanded: false });
    assert.ok(shown + 1 <= slots, `${total} matches push the add tile off the screen`);
  }
});

test('search appears only once the matches and the add tile no longer fit', () => {
  assert.deepEqual(tileWindow({ total: 5, slots: 6, expanded: false }), { overflow: false, shown: 5 });
  assert.deepEqual(tileWindow({ total: 6, slots: 6, expanded: false }), { overflow: true, shown: 5 });
  assert.deepEqual(tileWindow({ total: 6, slots: 6, expanded: true }), { overflow: true, shown: 6 });
});

test('a tile counts only when it fits whole, and a tiny window still shows one match', () => {
  const width = MATCH_TILE.minWidth * 2 + MATCH_TILE.gap;
  const height = MATCH_TILE.height * 2 + MATCH_TILE.gap;
  assert.equal(tilesThatFit({ width, height }), 4);
  assert.equal(tilesThatFit({ width: width - 1, height: height - 1 }), 2);
  assert.equal(tilesThatFit({ width: 0, height: 0 }), 2);
});

test('a damaged demo never offers to choose the player again, a failed recording does', () => {
  assert.equal(tileFailure('scan: truncated_demo: early end').demoUsable, false);
  assert.equal(tileFailure('parse: pov_demo: client recording').demoUsable, false);
  assert.equal(tileFailure('capture_stalled: no progress').demoUsable, true);
});

test('an unexplained failure does not vouch for the demo, and a retryable one does not ask to delete it', () => {
  assert.doesNotMatch(tileFailure('boom').hint, /está bien/);
  assert.doesNotMatch(tileFailure('steam_not_running: no client').retryMessage, /borra esta partida/);
});

test('a draft saved on an older job of the same demo stays on its tile', () => {
  const draft: StudioDraftEntry = { kind: 'short', id: 'old', storageKey: 'k', savedAt: 1, href: '/shorts/old' };
  const found = draftsByRow([{ jobIds: ['new', 'old'] }, { jobIds: ['other'] }], [draft]);
  assert.deepEqual([...found], [['new', [draft]]]);
});
