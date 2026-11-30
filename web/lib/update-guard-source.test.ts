import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readRunningWork } from '../../desktop/src/studio-work.ts';
import type { StreamJob } from './api/streams.ts';
import type { Video, VideoStatus } from './api/types.ts';
import { collectShellJobs } from './shell-activity.ts';

const VIDEO_STATUSES: readonly VideoStatus[] = ['queued', 'recording', 'composing', 'ready', 'failed'];
const STREAM_STATUSES: readonly StreamJob['status'][] = ['acquiring', 'uploaded', 'ready', 'rendering', 'rendered', 'failed'];

function guard(jobs: readonly string[], streams: readonly string[]): Promise<string | null> {
  return readRunningWork({
    orchestratorUrl: 'http://127.0.0.1:4100',
    token: 't',
    fetch: async (url) => ({
      ok: true,
      json: async () => ({ jobs: (url.includes('/api/stream-jobs') ? streams : jobs).map((status) => ({ status })) }),
    }),
  });
}

test('the update guard blocks only on work the header shows as active', async () => {
  for (const status of VIDEO_STATUSES) {
    const header = collectShellJobs({ videos: [{ id: 'v', title: 'v', map: 'de_mirage', score: '', mode: 'clean', createdAt: 0, status } as Video] });
    const active = header.some((job) => job.stage !== 'queued');
    assert.equal((await guard([status], [])) !== null, active, status);
  }
  for (const status of STREAM_STATUSES) {
    const header = collectShellJobs({ videos: [], streams: [{ id: 's', status, created_at: '2026-01-01T00:00:00Z' } as StreamJob] });
    const active = header.some((job) => job.stage !== 'queued');
    assert.equal((await guard([], [status])) !== null, active, status);
  }
});
