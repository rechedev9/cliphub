import assert from 'node:assert/strict';
import test from 'node:test';
import { canRatePlay, playFeedbackUrl, submitPlayFeedback } from './play-feedback.ts';

const JOB_ID = '11111111-1111-1111-1111-111111111111';

test('canRatePlay accepts kill plays with valid UUID job and segment id, rejects deaths and bad ids', () => {
  assert.equal(canRatePlay({ id: 'seg-001', matchId: JOB_ID }), true);
  assert.equal(canRatePlay({ id: 'seg-001', matchId: 'not-a-uuid' }), false);
  assert.equal(canRatePlay({ id: '../bad', matchId: JOB_ID }), false);
  assert.equal(canRatePlay({ id: 'death-001', matchId: JOB_ID, death: { headshot: true } }), false);
});

test('playFeedbackUrl encodes job and segment ids', () => {
  assert.equal(
    playFeedbackUrl({ jobId: JOB_ID, segmentId: 'seg-001' }),
    `/api/demos/${JOB_ID}/moments/seg-001/feedback`,
  );
});

test('submitPlayFeedback sends PUT and returns parsed rating', async () => {
  const originalFetch = globalThis.fetch;
  let seenUrl = '';
  let seenMethod = '';
  let seenBody = '';
  globalThis.fetch = async (input, init) => {
    seenUrl = typeof input === 'string' ? input : input.toString();
    seenMethod = init?.method ?? 'GET';
    seenBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ job_id: JOB_ID, segment_id: 'seg-001', rating: 1 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const rating = await submitPlayFeedback({ jobId: JOB_ID, segmentId: 'seg-001', rating: 1 });
    assert.equal(rating, 1);
    assert.equal(seenUrl, `/api/demos/${JOB_ID}/moments/seg-001/feedback`);
    assert.equal(seenMethod, 'PUT');
    assert.equal(seenBody, '{"rating":1}');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
