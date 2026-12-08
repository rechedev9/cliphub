import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EditionApiError } from '../api/edition-fetch.ts';
import { SERVICE_UNAVAILABLE_CODE } from '../api/types.ts';
import { serverError } from '../human-error.ts';
import {
  createStudioQueryClient,
  shouldRetryStudioQuery,
  STUDIO_MAX_RETRIES,
  STUDIO_QUERY_GC_TIME_MS,
  STUDIO_QUERY_STALE_TIME_MS,
} from './query-client.ts';
import { studioQueryKeys } from './query-keys.ts';

test('shouldRetryStudioQuery skips 4xx and edition-blocked errors', () => {
  assert.equal(shouldRetryStudioQuery(0, new EditionApiError('/api/demos/jobs', 'web')), false);
  assert.equal(shouldRetryStudioQuery(0, serverError('not found', { status: 404 })), false);
  assert.equal(shouldRetryStudioQuery(0, serverError('conflict', { status: 409 })), false);
});

test('shouldRetryStudioQuery retries 5xx up to STUDIO_MAX_RETRIES and offline once', () => {
  const serverErr = serverError('internal', { status: 500 });
  assert.equal(shouldRetryStudioQuery(0, serverErr), true);
  assert.equal(shouldRetryStudioQuery(1, serverErr), true);
  assert.equal(shouldRetryStudioQuery(STUDIO_MAX_RETRIES, serverErr), false);

  const offlineErr = serverError('offline', { status: 503 }, SERVICE_UNAVAILABLE_CODE);
  assert.equal(shouldRetryStudioQuery(0, offlineErr), true);
  assert.equal(shouldRetryStudioQuery(1, offlineErr), false);
});

test('createStudioQueryClient configures bounded GC and refetchOnWindowFocus', () => {
  const client = createStudioQueryClient();
  const defaults = client.getDefaultOptions();

  assert.equal(defaults.queries?.gcTime, STUDIO_QUERY_GC_TIME_MS);
  assert.equal(defaults.queries?.staleTime, STUDIO_QUERY_STALE_TIME_MS);
  assert.equal(defaults.queries?.refetchOnWindowFocus, true);
  assert.equal(defaults.mutations?.retry, false);
});

test('studioQueryKeys builds hierarchical keys across all domains', () => {
  assert.deepEqual(studioQueryKeys.activity, ['activity']);
  assert.deepEqual(studioQueryKeys.shellActivity, ['shell-activity']);
  assert.deepEqual(studioQueryKeys.status.captureReadiness, ['status', 'capture-readiness']);
  assert.deepEqual(studioQueryKeys.demos.detail('job-1'), ['demos', 'detail', 'job-1']);
  assert.deepEqual(studioQueryKeys.videos.list(), ['videos', 'list']);
  assert.deepEqual(studioQueryKeys.videos.list({ scope: 'shorts' }), ['videos', 'list', { scope: 'shorts' }]);
  assert.deepEqual(studioQueryKeys.streams.editPlan('stream-1'), ['streams', 'detail', 'stream-1', 'edit-plan']);
  assert.deepEqual(
    studioQueryKeys.faceit.ranking({ kind: 'country', code: 'es', offset: 0, limit: 20 }),
    ['faceit', 'ranking', { kind: 'country', code: 'es', offset: 0, limit: 20 }],
  );
  assert.deepEqual(studioQueryKeys.storage.space(60, 30), ['storage', 'space', 60, 30]);
  assert.deepEqual(studioQueryKeys.settings.steamAccount, ['settings', 'steam']);
  assert.deepEqual(studioQueryKeys.drafts.short('job-1'), ['drafts', 'short', 'job-1']);
  assert.deepEqual(studioQueryKeys.library.list, ['library', 'list']);
  assert.deepEqual(studioQueryKeys.library.teams, ['library', 'teams']);
  assert.deepEqual(studioQueryKeys.library.povJobs('j1,j2'), ['library', 'pov-jobs', 'j1,j2']);
  assert.deepEqual(studioQueryKeys.library.demo('demo-1'), ['library', 'demo', 'demo-1']);
  assert.deepEqual(
    studioQueryKeys.proMatches.page({ days: 7, team: '', event: '', map: '', page: 1 }),
    ['pro-matches', 'page', { days: 7, team: '', event: '', map: '', page: 1 }],
  );
  assert.deepEqual(studioQueryKeys.tactical.status('job-1'), ['tactical', 'status', 'job-1']);
  assert.deepEqual(studioQueryKeys.clipmind.account, ['clipmind', 'account']);
});
