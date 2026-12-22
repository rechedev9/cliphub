import assert from 'node:assert/strict';
import test from 'node:test';
import type { StreamPlay } from '../api/streams.ts';
import { warmupNote, withoutWarmup } from './warmup.ts';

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
  assert.match(warmupNote({ ignore: true, leftOut: 0, checked: false }), /Vuelve a buscar/);
  assert.match(warmupNote({ ignore: true, leftOut: 2, checked: true }), /^2 jugadas/);
});
