import test from 'node:test';
import assert from 'node:assert/strict';
import { planToPlays, type KillPlan } from '../api/map.ts';
import { preRolledPlays, preRolledSelection, timelineSelection } from './pre-roll.ts';
import { estimatedPlaySeconds, estimatedSelectionSeconds } from './short-selection.ts';

const TICKRATE = 64;
const at = (seconds: number): number => seconds * TICKRATE;

// One player: two plays of round 2 nine seconds apart, then one play of round 3.
const plan: KillPlan = {
  demo: { tickrate: TICKRATE },
  segments: [
    { id: 'seg-001', round: 2, tick_start: at(97), tick_end: at(110), kills: [{ tick: at(100) }, { tick: at(105) }] },
    { id: 'seg-002', round: 2, tick_start: at(111), tick_end: at(119), kills: [{ tick: at(114) }] },
    { id: 'seg-003', round: 3, tick_start: at(197), tick_end: at(205), kills: [{ tick: at(200) }] },
  ],
};
const plays = planToPlays('job', plan);
const all = new Set(plays.map((play) => play.id));

function estimate(preRollSeconds: 3 | 5 | 8, selectedIds: ReadonlySet<string> = all): number {
  return estimatedSelectionSeconds(preRolledSelection(plays, { selectedIds, preRollSeconds }));
}

test('the estimated length grows with the seconds before each kill', () => {
  assert.equal(estimate(3), 29, '13 + 8 + 8 s, the analysis cut');
  assert.equal(estimate(5), 34, 'round 2 becomes one play of 24 s, round 3 lasts 10 s');
  assert.equal(estimate(8), 40, 'round 2 becomes one play of 27 s, round 3 lasts 13 s');
});

test('plays the longer lead-in joins are recorded once, under the earlier play', () => {
  assert.deepEqual(preRolledSelection(plays, { selectedIds: all, preRollSeconds: 5 }).map((play) => play.id), ['seg-001', 'seg-003']);
  assert.deepEqual(preRolledSelection(plays, { selectedIds: all, preRollSeconds: 3 }).map((play) => play.id), ['seg-001', 'seg-002', 'seg-003']);
  assert.equal(estimate(5, new Set(['seg-002'])), 24, 'the later play alone still records the joined window');
  assert.equal(estimate(3, new Set(['seg-002'])), 8);
});

test('each play row shows the window the video records for it at the chosen pre-roll', () => {
  const rows = (preRollSeconds: 3 | 5 | 8): number[] => preRolledPlays(plays, preRollSeconds).map((play) => estimatedPlaySeconds(play));
  assert.deepEqual(rows(3), [13, 8, 8]);
  assert.deepEqual(rows(5), [24, 24, 10], 'either row of round 2 records the joined 24 s play');
  assert.deepEqual(rows(8), [27, 27, 13]);
  assert.deepEqual(preRolledPlays(plays, 8).map((play) => play.id), ['seg-001', 'seg-002', 'seg-003'], 'every play keeps its row');
});

test('timeline moves merged plays together and restores their editorial order independently of capture order', () => {
  const timeline = timelineSelection(plays, { selectedIds: all, preRollSeconds: 5 });
  const ids = timeline.move(1, 0);
  assert.deepEqual(ids, ['seg-003', 'seg-001', 'seg-002']);
  const reopened = timelineSelection(plays, { selectedIds: new Set(ids), preRollSeconds: 5, manual: true });
  assert.deepEqual(reopened.selectedPlays.map((play) => play.id), ids);
  assert.deepEqual(reopened.recorded.map((play) => play.id), ['seg-003', 'seg-001']);
  assert.equal(reopened.positions.get('seg-002'), 2);
  assert.deepEqual(reopened.move(0, 1), [...all]);
  assert.equal(timeline.move(0, -1), null);
  assert.deepEqual(timelineSelection(plays, { selectedIds: new Set(ids), preRollSeconds: 3 }).selectedPlays.map((play) => play.id), [...all]);
});

test('adding a play to a previously moved window keeps the exported IDs together', () => {
  const selectedIds = new Set(['seg-001', 'seg-003', 'seg-002']);
  for (const preRollSeconds of [5, 8] as const) {
    const timeline = timelineSelection(plays, { selectedIds, preRollSeconds, manual: true });
    assert.deepEqual(timeline.selectedPlays.map((play) => play.id), ['seg-001', 'seg-002', 'seg-003']);
    assert.deepEqual(timeline.recorded.map((play) => play.id), ['seg-001', 'seg-003']);
  }
});
