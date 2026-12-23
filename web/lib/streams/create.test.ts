import test from 'node:test';
import assert from 'node:assert/strict';
import type { StreamEditPlan } from '../api/streams.ts';
import { streamCreateLabel, streamCreateProblem, streamCreatingStep } from './create.ts';
import { joinStreamMoments } from './groups.ts';
import { EDIT_PLAN_SCHEMA_VERSION } from './plan.ts';

function plan(overrides: Partial<StreamEditPlan> = {}): StreamEditPlan {
  return {
    schema_version: EDIT_PLAN_SCHEMA_VERSION,
    variant: 'streamer-vertical-stack-40-60',
    face_crop_reviewed: true,
    clips: [
      { id: 'c1', start_seconds: 7, end_seconds: 24 },
      { id: 'c2', start_seconds: 40, end_seconds: 59 },
    ],
    ...overrides,
  };
}

test('the create button counts Shorts and says Crear Short once the moments are joined', () => {
  assert.equal(streamCreateLabel(plan()), 'Crear 2 Shorts');
  assert.equal(streamCreateLabel(joinStreamMoments(plan(), ['c1', 'c2'])), 'Crear Short');
});

test('what stops a Short names where to fix it', () => {
  const fix = (overrides: Partial<StreamEditPlan>) => streamCreateProblem({ plan: plan(overrides), sourceDuration: 600 })?.fix;
  assert.equal(fix({}), undefined);
  assert.equal(fix({ clips: [] }), 'moments');
  assert.equal(fix({ clips: [{ id: 'a', start_seconds: 590, end_seconds: 640 }] }), 'moments');
  assert.equal(fix({ face_crop_reviewed: false }), 'face');
  assert.equal(fix({ face_crop_reviewed: false, variant: 'streamer-fullframe-nocam' }), undefined);
  assert.equal(fix({ streamer_banner: { nick: 'no vale', platform: 'kick' } }), 'banners');
  assert.equal(fix({ keydrop_banner: { code: 'código malo' } }), 'banners');
});

test('the creating screen cuts while queued and edits once the encoder reports progress', () => {
  assert.equal(streamCreatingStep(null), 0);
  assert.equal(streamCreatingStep({ status: 'rendering', videos: [] }), 0);
  const progress = { variant: 'streamer-vertical-stack-40-60', percent: 10, clip: 1, clips: 2 };
  assert.equal(streamCreatingStep({ status: 'rendering', videos: [], render_progress: progress }), 1);
  assert.equal(streamCreatingStep({ status: 'rendered', videos: [] }), 2);
});
