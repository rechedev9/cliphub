import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Video } from '../api/types.ts';
import { cancelNeedsConfirm, creatingHref, parseCreatingPlan, sharesDemoWork } from './creating.ts';

function video(id: string, status: Video['status'], jobId = 'job'): Video {
  return { id, jobId, title: id, map: 'de_nuke', score: '', mode: 'clean', status, createdAt: 0 };
}

test('cancelling asks only when recorded work would be lost', () => {
  assert.equal(cancelNeedsConfirm(video('a', 'queued')), false);
  assert.equal(cancelNeedsConfirm({ status: 'recording', captureProgress: { done: 0, total: 3 } }), false);
  assert.equal(cancelNeedsConfirm({ status: 'recording', captureProgress: { done: 1, total: 3 } }), true);
  assert.equal(cancelNeedsConfirm(video('a', 'composing')), true);
});

test('a video sharing its demo with other work cannot cancel the demo job', () => {
  const second = video('a', 'recording');
  assert.equal(sharesDemoWork(second, [second, video('b', 'recording')]), true);
  assert.equal(sharesDemoWork(second, [second, video('b', 'ready'), video('c', 'recording', 'other')]), false);
});

test('the video id survives the href and a broken stored plan is ignored', () => {
  const url = new URL(creatingHref('job__a+b', 's1'), 'http://x');
  assert.equal(url.searchParams.get('video'), 'job__a+b');
  assert.equal(url.searchParams.get('series'), 's1');
  assert.equal(parseCreatingPlan('{'), null);
  assert.equal(parseCreatingPlan('{"minutes":"3","capture":true}'), null);
});
