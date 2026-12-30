import test from 'node:test';
import assert from 'node:assert/strict';
import type { Play } from '../api/types.ts';
import { PRODUCE_FORMAT } from '../clips/routes.ts';
import { produceReadyScreen } from './ready-screen.ts';

const play = (id: string, kills: number): Play => ({ id, matchId: 'm', label: id, kind: 'highlight', round: 1, kills });
const kills = [play('kill-1', 1)];
const deaths = [play('death-1', 0)];

test('a failed kills read shows the load error instead of a death reel', () => {
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: undefined, deaths, killsError: true }),
    'kills-error',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: undefined, deaths: [], killsError: true }),
    'kills-error',
  );
});

test('a failed kills read shows the load error in a one-player summary, not Sin kills', () => {
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.full, multiPov: false, kills: undefined, deaths: [], killsError: true }),
    'kills-error',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.full, multiPov: true, kills: undefined, deaths: [], killsError: true }),
    'kills-error',
  );
});

test('a failed background refetch keeps loaded kills or the screen already shown', () => {
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills, deaths, killsError: true }),
    'producer',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: undefined, deaths, killsError: true }),
    'kills-error',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: [], deaths, killsError: true }),
    'producer',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: [], deaths: [], killsError: true }),
    'episode-empty',
  );
});

test('real empty kills still open a death reel or offer the empty state', () => {
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: [], deaths, killsError: false }),
    'producer',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills, deaths, killsError: false }),
    'producer',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.short, multiPov: false, kills: [], deaths: [], killsError: false }),
    'episode-empty',
  );
  assert.equal(
    produceReadyScreen({ format: PRODUCE_FORMAT.full, multiPov: false, kills: [], deaths: [], killsError: false }),
    'summary-empty',
  );
});
