import test from 'node:test';
import assert from 'node:assert/strict';
import type { VisorEntry } from '../../lib/clips/visor-queue.ts';
import {
  computeVisorReelSlots,
  resolveCenterSlotTransform,
  resolveVisorGlowColor,
  visorCutHandoffMetadata,
  visorSlotTransform,
} from './visor-reel.ts';

function makeEntry(id: string, map = 'de_mirage'): VisorEntry {
  return {
    id,
    title: `Short ${id}`,
    mark: null,
    item: {
      id,
      title: `Short ${id}`,
      format: '9:16',
      playbackUrl: `/api/demos/job-${id}/renders/viral-60-clean/videos/seg-001.mp4`,
      posterUrl: `/api/demos/job-${id}/renders/viral-60-clean/covers/seg-001.jpg`,
      jobId: `job-${id}`,
      variant: 'viral-60-clean',
      artifactName: 'seg-001.mp4',
      revision: 'rev1',
      review: 'ready',
      warnings: [],
      source: 'demo',
    },
    source: {
      kind: 'demo',
      video: {
        id,
        jobId: `job-${id}`,
        title: `Short ${id}`,
        map,
        score: '13-9',
        mode: 'clean',
        variant: 'viral-60-clean',
        status: 'ready',
        createdAt: 1000,
        downloadUrl: `/api/demos/job-${id}/renders/viral-60-clean/videos/seg-001.mp4`,
      },
    },
    actions: [],
    rendering: false,
    renderFailed: false,
  };
}

test('computeVisorReelSlots mounts at most one active video slot while neighbors stay poster-only', () => {
  const entries = [makeEntry('a', 'de_mirage'), makeEntry('b', 'de_inferno'), makeEntry('c', 'de_nuke'), makeEntry('d', 'de_ancient')];

  for (let i = 0; i < entries.length; i += 1) {
    const slots = computeVisorReelSlots(entries, i);
    const videoSlots = slots.filter((slot) => slot.mountVideo);
    const posterSlots = slots.filter((slot) => slot.posterOnly);

    assert.equal(videoSlots.length, 1);
    assert.equal(videoSlots[0]?.entry.id, entries[i]?.id);
    assert.equal(videoSlots[0]?.offset, 0);
    assert.equal(videoSlots[0]?.depthTier, 'z3');
    assert.equal(posterSlots.length, slots.length - 1);
    for (const neighbor of posterSlots) {
      assert.equal(neighbor.mountVideo, false);
      assert.equal(neighbor.posterOnly, true);
      assert.equal(neighbor.depthTier, 'z1');
    }
  }
});

test('computeVisorReelSlots handles empty and boundary indices safely', () => {
  assert.deepEqual(computeVisorReelSlots([], 0), []);

  const entries = [makeEntry('first'), makeEntry('second')];
  const atStart = computeVisorReelSlots(entries, -5);
  assert.deepEqual(
    atStart.map((slot) => ({ id: slot.entry.id, offset: slot.offset, mountVideo: slot.mountVideo })),
    [
      { id: 'first', offset: 0, mountVideo: true },
      { id: 'second', offset: 1, mountVideo: false },
    ],
  );

  const atEnd = computeVisorReelSlots(entries, 99);
  assert.deepEqual(
    atEnd.map((slot) => ({ id: slot.entry.id, offset: slot.offset, mountVideo: slot.mountVideo })),
    [
      { id: 'first', offset: -1, mountVideo: false },
      { id: 'second', offset: 0, mountVideo: true },
    ],
  );
});

test('visorSlotTransform scales Z-depth and Y-rotation by --shell-depth so --shell-depth: 0 flattens', () => {
  const left = visorSlotTransform(-1);
  const center = visorSlotTransform(0);
  const right = visorSlotTransform(1);

  assert.match(left, /var\(--shell-depth/);
  assert.match(left, /rotateY\(calc\(16deg \* var\(--shell-depth, 1\)\)\)/);
  assert.match(center, /var\(--shell-depth/);
  assert.match(center, /rotateY\(0deg\)/);
  assert.match(right, /rotateY\(calc\(-16deg \* var\(--shell-depth, 1\)\)\)/);
});

test('resolveVisorGlowColor reflects known map palette and falls back cleanly for unknown maps', () => {
  const mirageGlow = resolveVisorGlowColor(makeEntry('a', 'de_mirage'));
  const vertigoGlow = resolveVisorGlowColor(makeEntry('b', 'de_vertigo'));
  const unknownGlow = resolveVisorGlowColor(makeEntry('c', 'de_custom_map'));

  assert.notEqual(mirageGlow, vertigoGlow);
  assert.match(mirageGlow, /^color-mix\(in srgb,/);
  assert.match(unknownGlow, /var\(--sp-brand-pulse\)/);
});

test('visorCutHandoffMetadata exposes ADR 0005 readiness metadata cleanly', () => {
  const ready = visorCutHandoffMetadata(makeEntry('a'));
  assert.equal(ready.readyForCut, true);
  assert.equal(ready.format, '9:16');
  assert.equal(ready.jobId, 'job-a');
  assert.equal(ready.variant, 'viral-60-clean');

  const renderingEntry: VisorEntry = { ...makeEntry('b'), rendering: true };
  assert.equal(visorCutHandoffMetadata(renderingEntry).readyForCut, false);
});

test('resolveCenterSlotTransform omits inline translate3d when flat and not dragging', () => {
  const spatial = visorSlotTransform(0);
  assert.equal(resolveCenterSlotTransform({ spatialTransform: spatial, flat: true, dragOffset: null }), undefined);
  assert.equal(resolveCenterSlotTransform({ spatialTransform: spatial, flat: true, dragOffset: 42 }), 'translateX(42px)');
  assert.equal(resolveCenterSlotTransform({ spatialTransform: spatial, flat: false, dragOffset: null }), spatial);
  assert.equal(
    resolveCenterSlotTransform({ spatialTransform: spatial, flat: false, dragOffset: 42 }),
    `${spatial} translateX(42px)`,
  );
});
