import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectCapturePreflight } from '../api/capture-preflight.ts';
import { captureGate } from './capture-gate.ts';

function report(codes: ReadonlyArray<readonly [string, 'blocker' | 'warning']>) {
  const projected = projectCapturePreflight({
    status: 'ready',
    can_launch_capture: true,
    cs2: {},
    steam: {},
    hlae: {},
    encoder: {},
    disk: {},
    findings: codes.map(([code, severity]) => ({ code, severity, title: code, message: code })),
  });
  assert.ok(projected);
  return projected;
}

const base = { checking: false, captureNeeded: true, recording: false };

test('only the first cause to fix shows, and solving it shows the next', () => {
  const both = captureGate({ ...base, report: report([['steam_not_running', 'blocker'], ['recorder_unavailable', 'blocker'], ['cs2_missing', 'blocker']]) });
  assert.equal(both.state === 'blocked' && both.blocker.fix, 'locate-cs2');
  const next = captureGate({ ...base, report: report([['steam_not_running', 'blocker']]) });
  assert.equal(next.state === 'blocked' && next.blocker.fix, 'open-steam');
});

test('a warning never blocks the create button', () => {
  const gate = captureGate({ ...base, report: report([['low_disk_space', 'warning'], ['cs2_build_mismatch', 'warning']]) });
  assert.equal(gate.state, 'ready');
  assert.equal(gate.state === 'ready' && gate.warnings.length, 2);
});

test('an unfinished check never reports a missing tool', () => {
  assert.equal(captureGate({ ...base, report: undefined, checking: true }).state, 'checking');
  assert.equal(captureGate({ ...base, report: undefined }).state, 'ready');
});

test('a video that reuses captures and a queue behind a recording are not blocked', () => {
  const missing = report([['cs2_missing', 'blocker']]);
  assert.equal(captureGate({ ...base, report: missing, captureNeeded: false }).state, 'ready');
  const running = report([['cs2_running', 'blocker']]);
  assert.equal(captureGate({ ...base, report: running, recording: true }).state, 'ready');
  assert.equal(captureGate({ ...base, report: running }).state, 'blocked');
});
