import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { after } from 'node:test';
import { TelemetryClient } from './telemetry-client.ts';
import { TelemetryJournal } from './telemetry-journal.ts';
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

// The client drops queued events outside its age window, so fixture times follow the clock.
function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

test('journal startup stays fail-open when an ineligible cursor cannot persist', () => {
  const directory = temporaryDirectory('cliphub-telemetry-journal-fail-');
  const errors = path.join(directory, 'obs', 'journal.jsonl');
  const queue = path.join(directory, 'queue.json');
  const unwritableCursorTarget = path.join(directory, 'cursor-is-a-directory');
  fs.mkdirSync(path.dirname(errors), { recursive: true });
  fs.mkdirSync(unwritableCursorTarget);
  fs.writeFileSync(errors, `${JSON.stringify({
    time: minutesAgo(9), stage: 'render', class: 'render:variant', message: 'local only',
  })}\n`);
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const logs: string[] = [];
  const client = new TelemetryClient({
    settings,
    queuePath: queue,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async () => ({ ok: true, status: 202 }),
    log: (message) => logs.push(message),
  });
  const journal = new TelemetryJournal({
    client,
    errorJournalPath: errors,
    spanJournalPath: path.join(directory, 'obs', 'spans.jsonl'),
    cursorPath: unwritableCursorTarget,
    log: (message) => logs.push(message),
  });
  assert.doesNotThrow(() => journal.start());
  journal.stop();
  client.update(true);
  journal.poll();
  assert.equal(fs.existsSync(queue), false);
  assert.ok(logs.some((message) => message.includes('cursor deferred')));
});

test('journal importer discards pre-notice events and filters messages without importing media metadata', () => {
  const directory = temporaryDirectory('cliphub-telemetry-journal-');
  const errors = path.join(directory, 'obs', 'journal.jsonl');
  const spans = path.join(directory, 'obs', 'spans.jsonl');
  const queue = path.join(directory, 'queue.json');
  fs.mkdirSync(path.dirname(errors), { recursive: true });
  fs.writeFileSync(spans, `${JSON.stringify({
    time: minutesAgo(10),
    stage: 'worker',
    name: 'parse:demo',
    result: 'ok',
    duration_ms: 10,
  })}\n`);
  fs.writeFileSync(errors, `${JSON.stringify({
    time: minutesAgo(9),
    stage: 'render',
    class: 'render:variant',
    message: 'C:\\Users\\Luis\\secret.dem token=abc',
    demo: 'secret.dem',
    target_steamid: '76561198000000000',
  })}\n`);
  const settings = new TelemetrySettingsStore(path.join(directory, 'settings.json'));
  const client = new TelemetryClient({
    settings,
    queuePath: queue,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async () => ({ ok: true, status: 202 }),
    log: () => {},
    performanceSampleRate: 1,
  });
  const journal = new TelemetryJournal({
    client,
    errorJournalPath: errors,
    spanJournalPath: spans,
    cursorPath: path.join(directory, 'cursors.json'),
    log: () => {},
  });

  journal.poll();
  assert.equal(fs.existsSync(queue), false);
  client.update(true);
  fs.appendFileSync(errors, `${JSON.stringify({
    time: minutesAgo(8),
    stage: 'record',
    class: 'record:demo',
    message: 'C:\\Users\\Luis\\new-secret.dem token=def',
  })}\n`);
  journal.poll();

  const queued = fs.readFileSync(queue, 'utf8');
  assert.match(queued, /pipeline\.error/);
  assert.match(queued, /record:demo/);
  assert.doesNotMatch(queued, /Users|secret\.dem|token|7656119/);
  let events = JSON.parse(queued).events;
  assert.equal(events.length, 1);

  fs.renameSync(errors, `${errors}.1`);
  fs.writeFileSync(errors, `${JSON.stringify({
    time: minutesAgo(7),
    stage: 'parse',
    class: 'parse:demo',
    message: 'parser failed: invalid header',
  })}\n`);
  journal.poll();
  events = JSON.parse(fs.readFileSync(queue, 'utf8')).events;
  assert.equal(events.length, 2);
  assert.equal(events[1].stage, 'parse');
  assert.equal(events[1].message, 'parser failed: invalid header');

  fs.appendFileSync(errors, `${JSON.stringify({
    time: minutesAgo(6),
    stage: 'player123',
    class: 'LuisPlayer',
    message: 'worker subprocess exited',
  })}\n`);
  journal.poll();
  events = JSON.parse(fs.readFileSync(queue, 'utf8')).events;
  assert.equal(events.length, 3);
  assert.equal(events[2].stage, 'unknown');
  assert.equal(events[2].class, 'unknown');
  assert.doesNotMatch(JSON.stringify(events), /player123|LuisPlayer/);
  assert.equal(events[2].message, 'worker subprocess exited');

  fs.appendFileSync(spans, `${JSON.stringify({
    time: minutesAgo(5),
    stage: 'worker',
    name: 'compose:final',
    result: 'ok',
    duration_ms: 250,
  })}\n`);
  fs.renameSync(spans, `${spans}.1`);
  fs.writeFileSync(spans, `${JSON.stringify({
    time: minutesAgo(4),
    stage: 'worker',
    name: 'render:variant',
    result: 'ok',
    duration_ms: 500,
  })}\n`);
  fs.renameSync(`${spans}.1`, `${spans}.2`);
  fs.renameSync(spans, `${spans}.1`);
  fs.writeFileSync(spans, `${JSON.stringify({
    time: minutesAgo(3),
    stage: 'worker',
    name: 'record:demo',
    result: 'ok',
    duration_ms: 750,
  })}\n`);
  journal.poll();
  events = JSON.parse(fs.readFileSync(queue, 'utf8')).events;
  assert.equal(events.length, 6);
  assert.deepEqual(
    events.slice(3).map((event: { name: string }) => event.name),
    ['compose:final', 'render:variant', 'record:demo'],
  );
});

test('journal importer keeps the class of a worker that may outlive the orchestrator', () => {
  const directory = temporaryDirectory('cliphub-telemetry-journal-orphan-');
  const errors = path.join(directory, 'obs', 'journal.jsonl');
  const queue = path.join(directory, 'queue.json');
  fs.mkdirSync(path.dirname(errors), { recursive: true });
  const client = new TelemetryClient({
    settings: new TelemetrySettingsStore(path.join(directory, 'settings.json')),
    queuePath: queue,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async () => ({ ok: true, status: 202 }),
    log: () => {},
  });
  const journal = new TelemetryJournal({
    client,
    errorJournalPath: errors,
    spanJournalPath: path.join(directory, 'obs', 'spans.jsonl'),
    cursorPath: path.join(directory, 'cursors.json'),
    log: () => {},
  });
  client.update(true);
  journal.poll();
  fs.writeFileSync(errors, `${JSON.stringify({
    time: minutesAgo(3),
    stage: 'worker',
    class: 'worker_job_unavailable',
    message: 'zv-editor.exe may outlive the orchestrator',
  })}\n`);
  journal.poll();

  const events = JSON.parse(fs.readFileSync(queue, 'utf8')).events;
  assert.equal(events.at(-1).class, 'worker_job_unavailable');
});

test('journal importer publishes allowlisted funnel events independently from diagnostics', () => {
  const directory = temporaryDirectory('cliphub-telemetry-journal-funnel-');
  const errors = path.join(directory, 'obs', 'journal.jsonl');
  const spans = path.join(directory, 'obs', 'spans.jsonl');
  const funnel = path.join(directory, 'obs', 'funnel.jsonl');
  const queue = path.join(directory, 'queue.json');
  fs.mkdirSync(path.dirname(errors), { recursive: true });
  fs.writeFileSync(funnel, `${JSON.stringify({ time: minutesAgo(5), name: 'funnel.demo_imported', outcome: 'ok' })}\n`);
  const client = new TelemetryClient({
    settings: new TelemetrySettingsStore(path.join(directory, 'settings.json')),
    queuePath: queue,
    release: '2.4.35',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
    fetch: async () => ({ ok: true, status: 202 }),
    log: () => {},
    performanceSampleRate: 0,
  });
  const journal = new TelemetryJournal({
    client,
    errorJournalPath: errors,
    spanJournalPath: spans,
    funnelJournalPath: funnel,
    cursorPath: path.join(directory, 'cursors.json'),
    log: () => {},
  });

  journal.poll();
  assert.equal(fs.existsSync(queue), false);

  client.update({ enabled: false, usageEnabled: true });
  fs.writeFileSync(errors, `${JSON.stringify({ time: minutesAgo(2), stage: 'parse', class: 'parse:demo', message: 'secret' })}\n`);
  fs.appendFileSync(funnel, `${JSON.stringify({ time: minutesAgo(2), name: 'funnel.unknown_step', outcome: 'ok' })}\n`);
  fs.appendFileSync(funnel, `${JSON.stringify({ time: minutesAgo(1), name: 'funnel.capture_completed', outcome: 'ok' })}\n`);
  journal.poll();

  const events = JSON.parse(fs.readFileSync(queue, 'utf8')).events;
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'funnel');
  assert.equal(events[0].name, 'funnel.capture_completed');
  assert.equal(events[0].outcome, 'ok');
});
