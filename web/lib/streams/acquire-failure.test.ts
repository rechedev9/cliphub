import test from 'node:test';
import assert from 'node:assert/strict';
import { streamAcquireFailure } from './acquire-failure.ts';

const SOURCE = 'https://www.twitch.tv/videos/123';

test('a retry is offered only when trying again can help', () => {
  const cases = [
    ['not_found', false],
    ['auth_required', false],
    ['too_large', false],
    ['unavailable', true],
    ['blocked', true],
    ['not_playable', true],
    ['error', true],
  ] as const;
  for (const [code, canRetry] of cases) {
    const failure = streamAcquireFailure({ failure_code: code, failure_reason: 'Texto del servidor.', source_url: SOURCE });
    assert.equal(failure.canRetry, canRetry, code);
    assert.equal(failure.detail, null, code);
  }
});

test('an unknown failure keeps the raw text out of the message', () => {
  const failure = streamAcquireFailure({ failure_reason: 'ffmpeg exited with code 1', source_url: SOURCE });
  assert.doesNotMatch(failure.message, /ffmpeg/);
  assert.equal(failure.detail, 'ffmpeg exited with code 1');
  assert.equal(failure.canRetry, true);
});

test('an uploaded file has no link to retry', () => {
  assert.equal(streamAcquireFailure({ failure_code: 'error' }).canRetry, false);
  assert.equal(streamAcquireFailure({ failure_code: 'error', source_url: '  ' }).canRetry, false);
});
