import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { after } from 'node:test';
import { TelemetryClient } from './telemetry-client.ts';
import { TelemetrySettingsStore } from './telemetry-settings.ts';

const temporaryDirectories: string[] = [];
after(() => {
  for (const directory of temporaryDirectories) fs.rmSync(directory, { recursive: true, force: true });
});

function temporaryDirectory(prefix: string): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

function fixture(responseStatus = 202, release = '2.4.35'): {
  client: TelemetryClient;
  queuePath: string;
  requests: Array<{ body: string; headers: Record<string, string> }>;
} {
  const directory = temporaryDirectory('cliphub-telemetry-client-');
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const queuePath = path.join(directory, 'queue.json');
  const requests: Array<{ body: string; headers: Record<string, string> }> = [];
  const client = new TelemetryClient({
    settings,
    queuePath,
    release,
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async (_input, init) => {
      requests.push({ body: init.body, headers: init.headers });
      return { ok: responseStatus >= 200 && responseStatus < 300, status: responseStatus };
    },
    log: () => {},
  });
  return { client, queuePath, requests };
}

test('waits for the informed choice and uploads only fixed error labels', async () => {
  const { client, queuePath, requests } = fixture();
  const event = {
    component: 'electron',
    name: 'desktop.boot_failed',
    stage: 'boot',
    class: 'boot_failed',
  };
  client.recordError(event);
  assert.equal(fs.existsSync(queuePath), false);

  client.update(true);
  client.recordError(event);
  await client.flush();

  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers['X-ClipHub-Ingest-Key'], 'public-ingest-key-with-24-characters');
  const posted = requests[0].body;
  assert.match(posted, /desktop\.boot_failed/);
  assert.doesNotMatch(posted, /summary|fingerprint|Users|7656119|token/);
  assert.equal(JSON.parse(fs.readFileSync(queuePath, 'utf8')).events.length, 0);
});

test('normalizes app versions to the collector release contract', async () => {
  const cases: Array<{ name: string; appVersion: string; want: string }> = [
    { name: 'prerelease with build metadata', appVersion: '2.4.35-beta.1+local', want: '2.4.35' },
    { name: 'malformed version uses the sentinel', appVersion: 'development', want: '0.0.0' },
  ];
  for (const tc of cases) {
    const { client, requests } = fixture(202, tc.appVersion);
    client.update(true);
    client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'exception' });
    await client.flush();
    assert.equal(JSON.parse(requests[0].body).events[0].release, tc.want, tc.name);
  }
});

test('disabling diagnostics aborts an in-flight upload before clearing the queue', async () => {
  const directory = temporaryDirectory('cliphub-telemetry-revoke-');
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const queuePath = path.join(directory, 'queue.json');
  let aborted = false;
  const client = new TelemetryClient({
    settings,
    queuePath,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async (_input, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        aborted = true;
        reject(new Error('aborted'));
      }, { once: true });
    }),
    log: () => {},
  });
  client.update(true);
  client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'exception' });
  const flushing = client.flush();
  await new Promise((resolve) => setImmediate(resolve));
  client.update(false);
  await flushing;
  assert.equal(aborted, true);
  assert.equal(fs.existsSync(queuePath), false);
});

test('a stale queue cannot upload after revocation even when deletion fails', async () => {
  const directory = temporaryDirectory('cliphub-telemetry-epoch-');
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const queuePath = path.join(directory, 'queue.json');
  let fetches = 0;
  const client = new TelemetryClient({
    settings,
    queuePath,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async () => {
      fetches++;
      return { ok: true, status: 202 };
    },
    removeQueue: () => { throw new Error('locked by antivirus'); },
    log: () => {},
  });
  client.update(true);
  client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'exception' });
  assert.equal(fs.existsSync(queuePath), true);
  client.update(false);
  client.update(true);
  await client.flush();
  assert.equal(fetches, 0);
  assert.equal(fs.existsSync(queuePath), true);
});

test('disabling diagnostics immediately deletes the pending queue', () => {
  const { client, queuePath } = fixture();
  client.update(true);
  client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'exception' });
  assert.equal(fs.existsSync(queuePath), true);
  client.update(false);
  assert.equal(fs.existsSync(queuePath), false);
});

test('isolates a rejected batch before discarding only its poison event', async () => {
  const directory = temporaryDirectory('cliphub-telemetry-isolate-');
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const queuePath = path.join(directory, 'queue.json');
  const batchClasses: string[][] = [];
  let sawThirdBatch: () => void = () => {};
  const thirdBatch = new Promise<void>((resolve) => { sawThirdBatch = resolve; });
  const client = new TelemetryClient({
    settings,
    queuePath,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async (_input, init) => {
      const events = JSON.parse(init.body).events as Array<{ class: string }>;
      batchClasses.push(events.map((event) => event.class));
      if (batchClasses.length === 3) sawThirdBatch();
      const rejected = events.length > 1 || events[0]?.class === 'poison';
      return { ok: !rejected, status: rejected ? 422 : 202 };
    },
    log: () => {},
  });
  client.update(true);
  client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'valid' });
  client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'poison' });
  await client.flush();
  await thirdBatch;
  await client.flush();
  assert.deepEqual(batchClasses, [['valid', 'poison'], ['valid'], ['poison']]);
  assert.equal(JSON.parse(fs.readFileSync(queuePath, 'utf8')).events.length, 0);
});

test('retains filtered error details and job correlation through the persisted upload queue', async () => {
  const { client, queuePath, requests } = fixture();
  client.update(true);
  const jobID = '8a46e7a4-d86a-4512-bc41-dc270a296461';
  client.recordError({
    component: 'orchestrator', name: 'pipeline.error', stage: 'worker', class: 'record:demo', jobID,
    message: 'capture POV verification failed: target 76561198000000000; console "C:\\Users\\Zach\\console.log" token=private',
  });
  const queued = JSON.parse(fs.readFileSync(queuePath, 'utf8')).events[0];
  assert.equal(queued.job_id, jobID);
  assert.match(queued.message, /capture POV verification failed/);
  assert.doesNotMatch(queued.message, /7656119|Zach|private|Users/);
  await client.flush();
  assert.deepEqual(JSON.parse(requests[0].body).events[0], queued);
});

test('diagnostic batches stay below the collector byte limit without losing events', async () => {
  const { client, requests, queuePath } = fixture();
  client.update(true);
  // Quotes double in JSON; event count alone is not a safe request-size bound.
  for (let i = 0; i < 20; i++) {
    client.recordError({
      component: 'electron', name: 'update.failed', stage: 'update', class: 'download',
      message: '" '.repeat(1024).trim(),
    });
  }
  for (let i = 0; i < 4; i++) await client.flush();
  assert.ok(requests.length > 1);
  assert.equal(requests.flatMap((request) => JSON.parse(request.body).events).length, 20);
  assert.ok(requests.every((request) => Buffer.byteLength(request.body) <= 60 * 1024));
  assert.equal(JSON.parse(fs.readFileSync(queuePath, 'utf8')).events.length, 0);
});

test('records allowlisted funnel events without sampling and gates them independently from diagnostics', async () => {
  const directory = temporaryDirectory('cliphub-telemetry-funnel-');
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const queuePath = path.join(directory, 'queue.json');
  const requests: Array<{ body: string }> = [];
  const client = new TelemetryClient({
    settings,
    queuePath,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async (_input, init) => {
      requests.push({ body: init.body });
      return { ok: true, status: 202 };
    },
    log: () => {},
    performanceSampleRate: 0,
  });

  client.recordFunnel({ component: 'orchestrator', name: 'funnel.demo_imported', outcome: 'ok' });
  assert.equal(fs.existsSync(queuePath), false);

  client.update({ enabled: false, usageEnabled: true });
  client.recordError({ component: 'electron', name: 'desktop.boot_failed', stage: 'boot', class: 'boot_failed' });
  client.recordSpan({ component: 'electron', name: 'desktop.boot', stage: 'boot', outcome: 'ok', durationMS: 50 });
  client.recordFunnel({ component: 'orchestrator', name: 'funnel.not_allowlisted' });
  client.recordFunnel({ component: 'orchestrator', name: 'funnel.demo_imported', outcome: 'ok' });
  client.recordFunnel({ component: 'renderer', name: 'funnel.video_exported' });
  await client.flush();

  assert.equal(requests.length, 1);
  const posted = JSON.parse(requests[0].body).events;
  assert.equal(posted.length, 2);
  assert.equal(posted[0].kind, 'funnel');
  assert.equal(posted[0].name, 'funnel.demo_imported');
  assert.equal(posted[0].stage, 'funnel');
  assert.equal(posted[0].outcome, 'ok');
  assert.equal(posted[1].name, 'funnel.video_exported');
  assert.equal(posted[1].outcome, undefined);

  client.update({ enabled: true, usageEnabled: false });
  client.recordFunnel({ component: 'orchestrator', name: 'funnel.job_created', outcome: 'ok' });
  client.recordError({ component: 'renderer', name: 'route.error', stage: 'renderer', class: 'exception' });
  await client.flush();
  assert.equal(requests.length, 2);
  const second = JSON.parse(requests[1].body).events;
  assert.equal(second.length, 1);
  assert.equal(second[0].kind, 'error');
});
