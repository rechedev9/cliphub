import assert from 'node:assert/strict';
import test from 'node:test';
import type { StreamPlay } from '../api/streams.ts';
import { canRecheckWarmup, uncheckedWarmup, warmupNote, withoutWarmup } from './warmup.ts';

const play = (id: string, extra: Partial<StreamPlay> = {}): StreamPlay => ({
  id,
  label: '1 kill',
  start_seconds: 0,
  end_seconds: 9,
  kill_seconds: [6],
  score: 20,
  ...extra,
});

const plays = [play('play-001', { warmup: true }), play('voice-001', { kind: 'voice_peak', marked: true, warmup: true }), play('play-002')];

test('ignoring warmup leaves out its kills and marked shouts, and off brings them back', () => {
  const on = withoutWarmup(plays, true);
  assert.deepEqual(on.plays.map((p) => p.id), ['play-002']);
  assert.equal(on.leftOut, 2);
  const off = withoutWarmup(plays, false);
  assert.equal(off.plays, plays);
  assert.equal(off.leftOut, 0);
});

test('the note never claims a count for a scan that did not check warmup', () => {
  assert.match(warmupNote({ ignore: true, leftOut: 0, unchecked: 0, checked: false }), /Vuelve a buscar/);
  assert.match(warmupNote({ ignore: true, leftOut: 2, unchecked: 0, checked: true }), /^2 jugadas/);
});

test('a play that could not be read stays, is named in the note and offers a new search', () => {
  const partly = [play('play-001', { warmup: true }), play('play-002', { warmup_unchecked: true })];
  const { plays: kept, leftOut } = withoutWarmup(partly, true);
  assert.deepEqual(kept.map((p) => p.id), ['play-002']);
  const result = { ignore: true, leftOut, unchecked: uncheckedWarmup(kept), checked: true };
  assert.match(warmupNote(result), /^1 jugada del calentamiento fuera\. No se ha podido comprobar 1 jugada/);
  assert.equal(canRecheckWarmup(result), true);
  assert.equal(canRecheckWarmup({ ...result, unchecked: 0 }), false);
  assert.equal(canRecheckWarmup({ ...result, ignore: false }), false);
  assert.equal(canRecheckWarmup({ ...result, unchecked: 0, checked: false }), true);
});
