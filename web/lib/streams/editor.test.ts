import test from 'node:test';
import assert from 'node:assert/strict';
import type { StreamEditPlan } from '../api/streams.ts';
import { EDIT_PLAN_SCHEMA_VERSION } from './plan.ts';
import { CREATE_FLOW_STEPS } from '../produce/create-flow.ts';
import {
  STREAM_WORKFLOW_STEPS,
  streamEditorSteps,
  streamFooterLabels,
  type StreamStep,
  streamPlanBlocker,
  streamVariantLabel,
  streamVariantNeedsFaceCrop,
  streamPreviewGroup,
  streamTimelineLabel,
} from './editor.ts';
import { joinStreamMoments, streamPlanShorts } from './groups.ts';

test('the editor rail continues the landing workflow with the same names and numbers', () => {
  assert.deepEqual(STREAM_WORKFLOW_STEPS, CREATE_FLOW_STEPS.stream);
  const steps = streamEditorSteps({ plan: plan() });
  assert.deepEqual(
    steps.map((step) => [step.number, step.label]),
    STREAM_WORKFLOW_STEPS.slice(1).map((label, index) => [String(index + 2), label]),
  );
});

test('the layout step names what the chosen variant renders', () => {
  const detail = (variant: StreamEditPlan['variant']) =>
    streamEditorSteps({ plan: plan({ variant }) }).find((s) => s.key === 'layout')
      ?.detail;
  assert.equal(detail('streamer-vertical-stack-40-60'), 'Cámara grande');
  assert.equal(detail('streamer-vertical-stack'), 'Cámara compacta');
  assert.equal(detail('streamer-fullframe-nocam'), 'Solo juego');
});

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
test('the editor has two steps after the link: jugadas and camera', () => {
  const state = (overrides: Partial<StreamEditPlan>) =>
    streamEditorSteps({ plan: plan(overrides) }).map((step) => [step.key, step.done]);
  assert.deepEqual(state({}), [['cuts', true], ['layout', true]]);
  assert.deepEqual(state({ face_crop_reviewed: false }), [['cuts', true], ['layout', false]]);
  assert.deepEqual(STREAM_WORKFLOW_STEPS.length, 3);
});
test('the footer announces the output before the camera and counts the joined Shorts on it', () => {
  const joined = joinStreamMoments(plan(), ['c1', 'c2']);
  const footer = (step: StreamStep) => streamFooterLabels({ step, plan: joined, sourceDuration: 600 });
  assert.equal(footer('cuts').count, '2 momentos · 0:36 en total');
  assert.match(footer('cuts').summary, /1 Short/);
  assert.equal(footer('layout').count, '1 Short · 2 momentos · 0:36 en total');
  assert.doesNotMatch(footer('layout').summary, /\d/);
});
test('the camera step previews the same edited group while Momentos edits individual cuts', () => {
  const sample = plan({ clips: [
    { id: 'a', start_seconds: 0, end_seconds: 10, edit: { speed: 2 } },
    { id: 'b', start_seconds: 84, end_seconds: 99 },
  ] });
  const group = streamPlanShorts(joinStreamMoments(sample, ['a', 'b']))[0];
  assert.equal(streamPreviewGroup('cuts', group), undefined);
  assert.equal(streamPreviewGroup('layout', group)?.durationSeconds, 20);
  assert.equal(streamPreviewGroup('layout', streamPlanShorts(sample)[0]), undefined);
});
test('an empty Solo juego project has no completed editing steps', () => {
  const empty = plan({ clips: [], variant: 'streamer-fullframe-nocam' });
  assert.equal(streamEditorSteps({ plan: empty }).some((step) => step.done), false);
});
test('in Momentos the footer names the momento to fix in place of the hint while one does not fit', () => {
  const broken = plan({ clips: [{ id: 'a', start_seconds: 10, end_seconds: 40 }, { id: 'b', start_seconds: 590, end_seconds: 640 }] });
  const fine = streamFooterLabels({ step: 'cuts', plan: plan(), sourceDuration: 600 }).summary;
  const issue = streamFooterLabels({ step: 'cuts', plan: broken, sourceDuration: 600 }).summary;
  assert.match(issue, /momento 2\b/);
  assert.notEqual(issue, fine);
  assert.doesNotMatch(fine, /momento \d/);
});
test('moments must exist before camera confirmation, and no-camera layouts skip it', () => {
  assert.equal(streamPlanBlocker(plan({ clips: [], face_crop_reviewed: false })), 'cuts');
  assert.equal(streamPlanBlocker(plan({ face_crop_reviewed: false })), 'layout');
  assert.equal(streamPlanBlocker(plan({ variant: 'streamer-fullframe-nocam', face_crop_reviewed: false })), null);
});

test('the timeline heading follows the monitor mode and names the Short out of all of them', () => {
  const shorts = streamPlanShorts(plan());
  assert.equal(streamTimelineLabel({ mode: 'source', shorts, clipId: 'c2' }), 'Recorrer el vídeo original');
  assert.equal(streamTimelineLabel({ mode: 'selected', shorts, clipId: 'c2' }), 'Short seleccionado · Short 2 de 2');
  assert.equal(streamTimelineLabel({ mode: 'sequence', shorts, clipId: 'c1' }), 'Todos los Shorts · ahora el Short 1 de 2');
  assert.equal(streamTimelineLabel({ mode: 'selected', shorts, clipId: null }), 'Recorrer el vídeo original');
  const joined = streamPlanShorts(joinStreamMoments(plan(), ['c1', 'c2']));
  assert.equal(streamTimelineLabel({ mode: 'selected', shorts: joined, clipId: 'c2' }), 'Short seleccionado · Short 1 de 1');
  assert.match(streamTimelineLabel({ mode: 'selected', shorts: joined, clipId: 'c2', moments: joined[0].clips }), /omento 2 de 2/);
  assert.match(streamTimelineLabel({ mode: 'sequence', shorts: joined, clipId: 'c1', moments: joined[0].clips }), /momento 1 de 2/);
});

test('a stored 16:9 plan asks for no camera and names its layout', () => {
  const stored = plan({ variant: 'streamer-landscape-16x9' });
  assert.equal(streamVariantNeedsFaceCrop(stored), false);
  assert.equal(streamVariantLabel(stored), 'Horizontal 16:9');
});
