import assert from 'node:assert/strict';
import test from 'node:test';
import { gameplayFrame, zoomGameplayFrame } from './game-framing.ts';

test('Solo juego shows the centered cover crop before dragging and keeps a shifted crop on reload', () => {
  const size = { width: 1920, height: 1080 };
  const base = gameplayFrame(size);
  assert.deepEqual(base, { x: (1 - 81 / 256) / 2, y: 0, width: 81 / 256, height: 1 });
  const right = { ...base, x: 1 - base.width };
  assert.deepEqual(gameplayFrame(size, right), right);
  assert.deepEqual(gameplayFrame({ width: 900, height: 3200 }), { x: 0, y: 0.25, width: 1, height: 0.5 });
});

test('zoom holds the current center, clamps the frame at the edges and preserves 9:16', () => {
  const base = gameplayFrame({ width: 1920, height: 1080 });
  const zoomed = zoomGameplayFrame({ base, frame: base, zoom: 2 });
  assert.equal(zoomed.y, 0.25);
  assert.equal(zoomed.x + zoomed.width / 2, 0.5);
  assert.equal((1920 * zoomed.width) / (1080 * zoomed.height), 9 / 16);
  const edge = zoomGameplayFrame({ base, frame: { ...zoomed, x: 1 - zoomed.width, y: 0.5 }, zoom: 1 });
  assert.equal(edge.x + edge.width, 1);
  assert.equal(edge.y, 0);
});
