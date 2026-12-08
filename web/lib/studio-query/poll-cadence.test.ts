import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TACTICAL_STATES } from '../api/tactical.ts';
import {
  AUTOPILOT_POLL_MS,
  CLIPMIND_SYNC_POLL_MS,
  LIBRARY_POLL_MS,
  MATCH_VIDEOS_POLL_MS,
  MATCH_VIDEOS_SSE_FALLBACK_MS,
  PENDING_DEMO_POLL_MS,
  PRO_MATCHES_POLL_MS,
  SHELL_MONITOR_POLL_MS,
  TACTICAL_POLL_MS,
  isTacticalSettled,
  resolveAutopilotPollInterval,
  resolveClipMindAccountPollInterval,
  resolveLibraryPollInterval,
  resolveMatchVideosPollInterval,
  resolvePendingDemoPollInterval,
  resolveProMatchesPollInterval,
  resolveShellMonitorInterval,
  resolveTacticalPollInterval,
} from './poll-cadence.ts';

test('resolveShellMonitorInterval keeps fast pace on active jobs, post-mutation window, or total rejection and stops when inactive', () => {
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: false,
      allRejected: true,
      hasJobs: true,
      now: 1000,
      fastUntil: 5000,
    }),
    false,
  );
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: true,
      allRejected: true,
      hasJobs: false,
      now: 10_000,
      fastUntil: 0,
    }),
    SHELL_MONITOR_POLL_MS.fastMs,
  );
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: true,
      allRejected: false,
      hasJobs: true,
      now: 10_000,
      fastUntil: 0,
    }),
    SHELL_MONITOR_POLL_MS.fastMs,
  );
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: true,
      allRejected: false,
      hasJobs: false,
      now: 10_000,
      fastUntil: 15_000,
    }),
    SHELL_MONITOR_POLL_MS.fastMs,
  );
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: true,
      allRejected: false,
      hasJobs: false,
      now: 15_000,
      fastUntil: 15_000,
    }),
    SHELL_MONITOR_POLL_MS.idleMs,
  );
});

test('resolveLibraryPollInterval polls fast while demos are pending and idles otherwise', () => {
  assert.equal(resolveLibraryPollInterval({ windowActive: false, hasPending: true }), false);
  assert.equal(resolveLibraryPollInterval({ windowActive: true, hasPending: true }), LIBRARY_POLL_MS.fastMs);
  assert.equal(resolveLibraryPollInterval({ windowActive: true, hasPending: false }), LIBRARY_POLL_MS.idleMs);
});

test('resolveMatchVideosPollInterval polls only while working and window active', () => {
  assert.equal(resolveMatchVideosPollInterval({ windowActive: false, working: true }), false);
  assert.equal(resolveMatchVideosPollInterval({ windowActive: true, working: false }), false);
  assert.equal(resolveMatchVideosPollInterval({ windowActive: true, working: true }), MATCH_VIDEOS_POLL_MS);
});

test('resolvePendingDemoPollInterval stops once match_id arrives and speeds up while queued or parsing', () => {
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: false, demo: { state: 'parsing' } }),
    false,
  );
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: true, demo: undefined }),
    false,
  );
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: true, demo: { state: 'ready', match_id: 'm-1' } }),
    false,
  );
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: true, demo: { state: 'queued' } }),
    PENDING_DEMO_POLL_MS.fastMs,
  );
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: true, demo: { state: 'parsing' } }),
    PENDING_DEMO_POLL_MS.fastMs,
  );
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: true, demo: { state: 'failed' } }),
    PENDING_DEMO_POLL_MS.idleMs,
  );
});

test('resolveProMatchesPollInterval retries faster on error and refreshes slowly on success', () => {
  assert.equal(resolveProMatchesPollInterval({ windowActive: false, hasError: true }), false);
  assert.equal(resolveProMatchesPollInterval({ windowActive: true, hasError: true }), PRO_MATCHES_POLL_MS.retryMs);
  assert.equal(resolveProMatchesPollInterval({ windowActive: true, hasError: false }), PRO_MATCHES_POLL_MS.refreshMs);
});

test('resolveTacticalPollInterval polls fast during queued/running, idles on none/error, and stops when settled', () => {
  assert.equal(isTacticalSettled(TACTICAL_STATES.ready), true);
  assert.equal(isTacticalSettled(TACTICAL_STATES.failed), true);
  assert.equal(isTacticalSettled(TACTICAL_STATES.running), false);
  assert.equal(resolveTacticalPollInterval({ windowActive: false, state: TACTICAL_STATES.running }), false);
  assert.equal(resolveTacticalPollInterval({ windowActive: true, state: TACTICAL_STATES.ready }), false);
  assert.equal(resolveTacticalPollInterval({ windowActive: true, state: TACTICAL_STATES.failed }), false);
  assert.equal(resolveTacticalPollInterval({ windowActive: true, state: TACTICAL_STATES.queued }), TACTICAL_POLL_MS.fastMs);
  assert.equal(resolveTacticalPollInterval({ windowActive: true, state: TACTICAL_STATES.running }), TACTICAL_POLL_MS.fastMs);
  assert.equal(resolveTacticalPollInterval({ windowActive: true, state: TACTICAL_STATES.none }), TACTICAL_POLL_MS.idleMs);
  assert.equal(resolveTacticalPollInterval({ windowActive: true, state: undefined }), TACTICAL_POLL_MS.idleMs);
});

test('resolveClipMindAccountPollInterval polls every 2s only while syncing', () => {
  assert.equal(resolveClipMindAccountPollInterval({ syncing: true }), CLIPMIND_SYNC_POLL_MS);
  assert.equal(resolveClipMindAccountPollInterval({ syncing: false }), false);
});

test('poll-cadence helpers space out background polling when sseConnected is true and restore fallback when false', () => {
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: true,
      allRejected: false,
      hasJobs: true,
      now: 10_000,
      fastUntil: 0,
      sseConnected: true,
    }),
    SHELL_MONITOR_POLL_MS.sseFallbackMs,
  );
  assert.equal(
    resolveShellMonitorInterval({
      windowActive: true,
      allRejected: true,
      hasJobs: true,
      now: 10_000,
      fastUntil: 0,
      sseConnected: true,
    }),
    SHELL_MONITOR_POLL_MS.fastMs,
  );
  assert.equal(
    resolveLibraryPollInterval({ windowActive: true, hasPending: true, sseConnected: true }),
    LIBRARY_POLL_MS.sseFallbackMs,
  );
  assert.equal(
    resolveMatchVideosPollInterval({ windowActive: true, working: true, sseConnected: true }),
    MATCH_VIDEOS_SSE_FALLBACK_MS,
  );
  assert.equal(
    resolvePendingDemoPollInterval({ windowActive: true, demo: { state: 'parsing' }, sseConnected: true }),
    PENDING_DEMO_POLL_MS.sseFallbackMs,
  );
  assert.equal(
    resolveTacticalPollInterval({ windowActive: true, state: TACTICAL_STATES.running, sseConnected: true }),
    TACTICAL_POLL_MS.sseFallbackMs,
  );
  assert.equal(
    resolveAutopilotPollInterval({ windowActive: true, hasInFlight: true, sseConnected: false }),
    AUTOPILOT_POLL_MS.activeMs,
  );
  assert.equal(
    resolveAutopilotPollInterval({ windowActive: true, hasInFlight: true, sseConnected: true }),
    AUTOPILOT_POLL_MS.sseFallbackMs,
  );
  assert.equal(
    resolveAutopilotPollInterval({ windowActive: true, hasInFlight: false, sseConnected: false }),
    false,
  );
});
