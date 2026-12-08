import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { after } from 'node:test';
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

test('creates an enabled but unacknowledged pseudonymous installation', () => {
  const directory = temporaryDirectory('cliphub-telemetry-settings-');
  const file = path.join(directory, 'telemetry.json');
  const store = new TelemetrySettingsStore(file);
  const status = store.get();

  assert.equal(status.enabled, true);
  assert.equal(status.usageEnabled, true);
  assert.equal(status.noticeAcknowledged, false);
  assert.match(status.supportCode, /^CH(?:-[A-F0-9]{4}){5}$/);
  assert.equal(store.eligible(), false);
  assert.equal(store.usageEligible(), false);

  assert.deepEqual(store.update({ enabled: false }), {
    ...status,
    enabled: false,
    usageEnabled: true,
    noticeAcknowledged: true,
  });
  assert.equal(store.eligible(), false);
  assert.equal(store.usageEligible(), true);
  assert.equal(new TelemetrySettingsStore(file).get().supportCode, status.supportCode);

  assert.deepEqual(store.update({ usageEnabled: false }), {
    ...status,
    enabled: false,
    usageEnabled: false,
    noticeAcknowledged: true,
  });
  assert.equal(store.usageEligible(), false);
});

test('migrates v3 settings into v4 with a new consent epoch and preserved support code', () => {
  const directory = temporaryDirectory('cliphub-telemetry-v3-');
  const file = path.join(directory, 'telemetry.json');
  const v3 = {
    schemaVersion: 3,
    installationId: 'a20a070d-c99f-4744-a613-5759d6ecc74c',
    supportCode: 'CH-ABCD-1234-5678-90AB-CDEF',
    enabled: false,
    noticeAcknowledged: true,
    consentEpoch: 'b838ff59-f6a1-49fc-b11d-7478550238d1',
  };
  fs.writeFileSync(file, `${JSON.stringify(v3)}\n`);
  const store = new TelemetrySettingsStore(file);
  const status = store.get();
  assert.equal(status.supportCode, v3.supportCode);
  assert.equal(status.enabled, false);
  assert.equal(status.usageEnabled, true);
  assert.equal(status.noticeAcknowledged, false);
  assert.notEqual(store.consentEpoch(), v3.consentEpoch);
  assert.equal(store.eligible(), false);
  assert.equal(store.usageEligible(), false);
});

test('each consent change rotates a persisted queue epoch', () => {
  const directory = temporaryDirectory('cliphub-telemetry-consent-');
  const file = path.join(directory, 'telemetry.json');
  const store = new TelemetrySettingsStore(file);
  const initial = store.consentEpoch();
  store.update(false);
  const revoked = store.consentEpoch();
  assert.notEqual(revoked, initial);
  assert.equal(new TelemetrySettingsStore(file).consentEpoch(), revoked);
  store.update(true);
  assert.notEqual(store.consentEpoch(), revoked);
});
