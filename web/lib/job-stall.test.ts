import { strict as assert } from 'node:assert';
import test from 'node:test';
import { progressSince, stallNotice } from './job-stall.ts';
import type { ShellJob } from './shell-activity.ts';

const MIN = 60_000;

function job(overrides: Partial<ShellJob> & Pick<ShellJob, 'stage'>): ShellJob {
  return { id: 'r1', kind: 'reel', title: 'Mirage', startedAt: 0, progress: null, href: '/mis-videos', ...overrides };
}

function stalledFor(previous: ShellJob, next: ShellJob, minutes: number): string | null {
  const since = progressSince([previous], new Map(), [previous], 0);
  const later = progressSince([previous], since, [next], minutes * MIN);
  return stallNotice(next, later.get(next.id), minutes * MIN)?.label ?? null;
}

test('a capture stuck on the same round for 20 min shows the notice', () => {
  const capture = job({ stage: 'recording', progress: { done: 3, total: 9 } });
  assert.equal(stalledFor(capture, capture, 19), null);
  assert.equal(stalledFor(capture, capture, 20), 'Sin progreso desde hace 20 min');
});

test('a capture that moved to the next round starts the count again', () => {
  const before = job({ stage: 'recording', progress: { done: 3, total: 9 } });
  const after = job({ stage: 'recording', progress: { done: 4, total: 9 } });
  assert.equal(stalledFor(before, after, 25), null);
});

test('a render stuck at the same percent for 20 min shows the notice', () => {
  const render = job({ stage: 'composing', progress: { done: 40, total: 100, percent: 40 } });
  assert.equal(stalledFor(render, render, 45), 'Sin progreso desde hace 45 min');
});

test('a scan gets both of its 15 min attempts before the notice', () => {
  const scan = job({ id: 'parse:j1', kind: 'parse', stage: 'parsing' });
  assert.equal(stalledFor(scan, scan, 29), null);
  assert.equal(stalledFor(scan, scan, 30), 'Sin progreso desde hace 30 min');
});

test('a job that changes stage starts the count again', () => {
  const capture = job({ stage: 'recording', progress: { done: 9, total: 9 } });
  const render = job({ stage: 'composing', progress: null });
  assert.equal(stalledFor(capture, render, 25), null);
});

test('queued work and stream downloads never show the notice', () => {
  assert.equal(stalledFor(job({ stage: 'queued' }), job({ stage: 'queued' }), 120), null);
  const download = job({ id: 'stream:s1', kind: 'stream', stage: 'acquiring' });
  assert.equal(stalledFor(download, download, 120), null);
});

test('a stream render stuck on the same clip for 20 min shows the notice', () => {
  const stream = job({ id: 'stream:s1', kind: 'stream', stage: 'composing', progress: { done: 0, total: 3, percent: 10 } });
  assert.equal(stalledFor(stream, stream, 19), null);
  assert.equal(stalledFor(stream, stream, 20), 'Sin progreso desde hace 20 min');
});
