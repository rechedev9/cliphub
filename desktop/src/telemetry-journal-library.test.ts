import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { TelemetryClient } from './telemetry-client.ts';
import { TelemetryJournal } from './telemetry-journal.ts';
import { TelemetrySettingsStore } from './telemetry-settings.ts';

test('a library copied to another disk does not send its old journal again', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-journal-move-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const errors = path.join(directory, 'errors.jsonl');
  const spans = path.join(directory, 'spans.jsonl');
  const line = `${JSON.stringify({ time: '2026-12-22T10:00:00Z', stage: 'render', class: 'error', error: 'failed' })}\n`;
  fs.writeFileSync(errors, '');
  fs.writeFileSync(spans, '');
  const client = new TelemetryClient({
    settings: new TelemetrySettingsStore(path.join(directory, 'settings.json')), queuePath: path.join(directory, 'queue.json'), release: '2.4.57',
    config: { endpoint: 'https://collector.example/v1/ingest', ingestKey: 'test' }, log: () => {},
  });
  client.update(true);
  const batches: number[] = [];
  t.mock.method(client, 'recordBatch', (sent: readonly unknown[]) => { batches.push(sent.length); });
  const journal = new TelemetryJournal({ client, errorJournalPath: errors, spanJournalPath: spans, cursorPath: path.join(directory, 'cursors.json'), log: () => {} });
  t.after(() => journal.stop());
  journal.poll();
  fs.appendFileSync(errors, line);
  journal.poll();
  assert.deepEqual(batches, [0, 1]);

  journal.followLibrary(false);
  fs.renameSync(errors, `${errors}.away`);
  journal.start();
  assert.equal(batches.length, 2);
  fs.copyFileSync(`${errors}.away`, errors);
  journal.followLibrary(true);
  fs.appendFileSync(errors, line);
  journal.poll();

  assert.deepEqual(batches, [0, 1, 0, 1]);
});
