import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoTimesUrl } from './demo-times.ts';

test('the tick export keeps the video revision and skips videos without a demo render', () => {
  assert.equal(
    demoTimesUrl('/api/demos/job-1/renders/short-9x16/videos/seg-001?revision=abc'),
    '/api/demos/job-1/renders/short-9x16/videos/seg-001/demo-times?revision=abc',
  );
  assert.equal(demoTimesUrl('/api/streams/s/renders/v/videos/clip'), null);
  assert.equal(demoTimesUrl(undefined), null);
});
