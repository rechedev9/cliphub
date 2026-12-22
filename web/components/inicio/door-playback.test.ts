import assert from 'node:assert/strict';
import test from 'node:test';
import { doorToPlay } from './door-playback.ts';

const MOVING = { reducedMotion: false, captureActive: false, windowActive: true };

test('the door under the pointer plays, before the one with focus', () => {
  assert.equal(doorToPlay({ hovered: null, focused: null }, MOVING), null);
  assert.equal(doorToPlay({ hovered: null, focused: 'full' }, MOVING), 'full');
  assert.equal(doorToPlay({ hovered: 'stream', focused: 'full' }, MOVING), 'stream');
});

test('every door stays still with reduced motion, during a capture or in an inactive window', () => {
  const attention = { hovered: 'short', focused: 'short' } as const;
  assert.equal(doorToPlay(attention, { ...MOVING, reducedMotion: true }), null);
  assert.equal(doorToPlay(attention, { ...MOVING, captureActive: true }), null);
  assert.equal(doorToPlay(attention, { ...MOVING, windowActive: false }), null);
});
