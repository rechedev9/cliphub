import test from 'node:test';
import assert from 'node:assert/strict';
import type { StreamEditPlan, StreamJob } from '../api/streams.ts';
import { knownStreamKind, sortStreamJobs, streamClipCount, streamCutMarks, streamJobShortCount, streamJobTag, streamListCadence, streamProjectActions } from './list.ts';

function job(status: StreamJob['status'], created = '2026-09-01T10:00:00Z'): StreamJob {
  return { id: `job-${status}-${created}`, status, created_at: created };
}

test('each job status maps to one row chip', () => {
  const cases: [StreamJob['status'], string, boolean][] = [
    ['uploaded', 'En edición', false],
    ['ready', 'En edición', false],
    ['rendered', 'Listo', false],
    ['rendering', 'Exportando', true],
    ['failed', 'Error', false],
    ['acquiring', 'Descargando', true],
  ];
  for (const [status, label, busy] of cases) {
    const tag = streamJobTag(job(status));
    assert.equal(tag.label, label);
    assert.equal(tag.busy, busy);
  }
});

test('the list polls fast only while a job is acquiring or rendering', () => {
  assert.equal(streamListCadence([job('ready'), job('rendered')]), 'idle');
  assert.equal(streamListCadence([job('ready'), job('rendering')]), 'fast');
  assert.equal(streamListCadence([job('acquiring')]), 'fast');
  assert.equal(streamListCadence([]), 'idle');
});

test('jobs sort newest first by their last update', () => {
  const older = job('ready', '2026-09-01T10:00:00Z');
  const newer = { ...job('ready', '2026-09-01T09:00:00Z'), updated_at: '2026-09-02T09:00:00Z' };
  assert.deepEqual(
    sortStreamJobs([older, newer]).map((entry) => entry.id),
    [newer.id, older.id],
  );
});

test('streamClipCount prefers the list row count and falls back to the plan', () => {
  assert.equal(streamClipCount({ clip_count: 3 }), 3);
  assert.equal(streamClipCount({ clip_count: 0, edit_plan: { schema_version: '1', variant: 'streamer-fullframe-nocam', clips: [{ id: 'c1', start_seconds: 0, end_seconds: 5 }] } }), 0);
  assert.equal(streamClipCount({ edit_plan: { schema_version: '1', variant: 'streamer-fullframe-nocam', clips: [{ id: 'c1', start_seconds: 0, end_seconds: 5 }] } }), 1);
  assert.equal(streamClipCount({}), 0);
});

test('streamJobShortCount counts a joined group once and falls back to the moments', () => {
  const clips = [
    { id: 'c1', start_seconds: 0, end_seconds: 5 },
    { id: 'c2', start_seconds: 7, end_seconds: 9 },
    { id: 'c3', start_seconds: 12, end_seconds: 15 },
  ];
  const groups = [{ id: 'g1', clip_ids: ['c1', 'c2'] }];
  assert.equal(streamJobShortCount({ clip_count: 6, short_count: 5 }), 5);
  assert.equal(streamJobShortCount({ edit_plan: { schema_version: '1', variant: 'streamer-fullframe-nocam', clips, groups } }), 2);
  assert.equal(streamJobShortCount({ clip_count: 3 }), 3);
});

test('streamCutMarks places each cut in the source and needs the plan and the length', () => {
  const editPlan: StreamEditPlan = {
    schema_version: '1',
    variant: 'streamer-fullframe-nocam',
    clips: [
      { id: 'a', start_seconds: 30, end_seconds: 60 },
      { id: 'b', start_seconds: 290, end_seconds: 400 },
    ],
  };
  assert.deepEqual(streamCutMarks({ edit_plan: editPlan, probe: { duration_seconds: 300 } }), [
    { id: 'a', leftPercent: 10, widthPercent: 10 },
    { id: 'b', leftPercent: 290 / 3, widthPercent: 100 - 290 / 3 },
  ]);
  assert.equal(streamCutMarks({ probe: { duration_seconds: 300 } }), null);
  assert.equal(streamCutMarks({ edit_plan: editPlan }), null);
});

test('a VOD project card offers the Shorts and the resumen; a short clip only the Shorts', () => {
  const vod: StreamJob = { ...job('ready'), source_kind: 'vod', probe: { duration_seconds: 3600 } };
  assert.deepEqual(streamProjectActions(vod), { shortsLabel: 'Hacer Shorts', summary: true });
  assert.deepEqual(streamProjectActions({ ...vod, source_kind: 'clip' }), { shortsLabel: 'Hacer Shorts', summary: false });
  assert.deepEqual(streamProjectActions({ ...vod, source_kind: undefined }), { shortsLabel: 'Hacer Shorts', summary: false });
  assert.deepEqual(streamProjectActions({ ...vod, status: 'rendered' }), { shortsLabel: 'Ver Shorts', summary: true });
});

test('a VOD whose video is not on this PC offers no resumen', () => {
  const vod: StreamJob = { ...job('acquiring'), source_kind: 'vod' };
  assert.deepEqual(streamProjectActions(vod), { shortsLabel: 'Ver progreso', summary: false });
  assert.deepEqual(streamProjectActions({ ...vod, status: 'failed' }), { shortsLabel: 'Revisar proyecto', summary: false });
  assert.equal(streamProjectActions({ ...vod, status: 'failed', probe: { duration_seconds: 3600 } }).summary, true);
});

test('a download that has not told its kind is not called a clip', () => {
  assert.equal(knownStreamKind({ status: 'acquiring' }), undefined);
  assert.equal(knownStreamKind({ status: 'failed' }), undefined);
  assert.equal(knownStreamKind({ status: 'ready' }), 'clip');
  assert.equal(knownStreamKind({ status: 'acquiring', source_kind: 'vod' }), 'vod');
});
