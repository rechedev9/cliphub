import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { TelemetryClient } from './telemetry-client.ts';
import { TelemetryJournal } from './telemetry-journal.ts';
import { TelemetrySettingsStore } from './telemetry-settings.ts';
import {
  handleTelemetrySettingsAction,
  parseTelemetryEventRequest,
  recordRendererTelemetryEvent,
  rendererErrorClass,
} from './telemetry-ipc.ts';

test('parses only allowlisted renderer event codes', () => {
  assert.deepEqual(parseTelemetryEventRequest({ kind: 'error', name: 'route.error' }), {
    kind: 'error',
    name: 'route.error',
  });
  assert.deepEqual(parseTelemetryEventRequest({
    kind: 'span',
    name: 'navigation.load',
    durationMS: 125.5,
  }), {
    kind: 'span',
    name: 'navigation.load',
    durationMS: 125.5,
  });
  assert.deepEqual(parseTelemetryEventRequest({
    kind: 'funnel',
    name: 'funnel.video_exported',
  }), {
    kind: 'funnel',
    name: 'funnel.video_exported',
  });
  assert.deepEqual(parseTelemetryEventRequest({
    kind: 'funnel',
    name: 'funnel.capture_completed',
    outcome: 'ok',
  }), {
    kind: 'funnel',
    name: 'funnel.capture_completed',
    outcome: 'ok',
  });
});

test('files stream preview media errors apart from renderer exceptions', () => {
  assert.equal(parseTelemetryEventRequest({ kind: 'error', name: 'stream_preview.error' }).name, 'stream_preview.error');
  assert.equal(rendererErrorClass('stream_preview.error'), 'media_error');
  assert.equal(rendererErrorClass('global.error'), 'exception');
});

test('rejects arbitrary renderer text, labels, and event codes', () => {
  for (const value of [
    null,
    { kind: 'log', message: 'everything' },
    { kind: 'error', name: 'route.error', summary: 'C:\\demo.dem' },
    { kind: 'error', name: 'arbitrary.error' },
    { kind: 'span', name: 'navigation.load', durationMS: -1 },
    { kind: 'span', name: 'arbitrary.span', durationMS: 10 },
    { kind: 'span', name: 'navigation.load', outcome: 'secret', durationMS: 10 },
    { kind: 'funnel', name: 'funnel.secret' },
    { kind: 'funnel', name: 'funnel.video_exported', outcome: 'secret' },
    { kind: 'funnel', name: 'funnel.video_exported', extra: 'x' },
  ]) {
    assert.throws(() => parseTelemetryEventRequest(value), /invalid telemetry event/);
  }
});

test('retains the renderer cause and stack while filtering sensitive error text at IPC', () => {
  const request = parseTelemetryEventRequest({ kind: 'error', name: 'route.error',
    message: 'TypeError: render failed; token=private-renderer-token\n at render (C:\\Users\\Alice\\component.ts:42)\nCaused by: backend unavailable' });
  assert.equal(request.kind, 'error');
  if (request.kind !== 'error') throw new Error('expected an error');
  assert.match(request.message ?? '', /TypeError: render failed/);
  assert.match(request.message ?? '', /Caused by: backend unavailable/);
  assert.doesNotMatch(request.message ?? '', /Alice|private-renderer-token/);
  assert.throws(() => parseTelemetryEventRequest({ kind: 'error', name: 'route.error', message: { credentials: 'secret' } }));
  assert.throws(() => parseTelemetryEventRequest({ kind: 'error', name: 'route.error', message: 'x'.repeat(65537) }));
});

test('handles telemetry settings IPC and renderer funnel events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-telemetry-ipc-'));
  try {
    const queuePath = path.join(dir, 'queue.json');
    const client = new TelemetryClient({
      settings: new TelemetrySettingsStore(path.join(dir, 'settings.json')),
      queuePath,
      release: '2.4.35',
      config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'public-ingest-key-with-24-characters' },
      fetch: async () => ({ ok: true, status: 202 }),
      log: () => {},
    });
    const journal = new TelemetryJournal({
      client,
      errorJournalPath: path.join(dir, 'errors.jsonl'),
      spanJournalPath: path.join(dir, 'spans.jsonl'),
      cursorPath: path.join(dir, 'cursors.json'),
      log: () => {},
    });
    const updated = handleTelemetrySettingsAction(
      { action: 'telemetry-update', enabled: false, usageEnabled: true },
      { client, journal, diagnosticLogs: null, log: () => {} },
    );
    assert.ok(typeof updated === 'object' && updated !== null);
    assert.equal('enabled' in updated && updated.enabled, false);
    assert.equal('usageEnabled' in updated && updated.usageEnabled, true);
    assert.equal(recordRendererTelemetryEvent({ kind: 'funnel', name: 'funnel.video_exported' }, client).ok, true);
    assert.equal(recordRendererTelemetryEvent({ kind: 'funnel', name: 'funnel.invalid' }, client).ok, false);
    const events = JSON.parse(fs.readFileSync(queuePath, 'utf8')).events;
    assert.equal(events.length, 1);
    assert.equal(events[0].name, 'funnel.video_exported');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
