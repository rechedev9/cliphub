import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { type TestContext } from 'node:test';
import { createBootFailures, type BootFailures } from './boot-failures.ts';
import type { TelemetryErrorInput } from './telemetry-client.ts';

interface Harness {
  failures: BootFailures;
  issuesFile: string;
  logs: string[];
  errors: TelemetryErrorInput[];
  savedCodes: () => string[];
}

function harness(t: TestContext): Harness {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boot-failures-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const issuesFile = path.join(dir, 'boot-issues.json');
  const logs: string[] = [];
  const errors: TelemetryErrorInput[] = [];
  const failures = createBootFailures({
    issuesFile,
    logLine: (text) => logs.push(text),
    recordError: (input) => errors.push(input),
  });
  const savedCodes = (): string[] => {
    if (!fs.existsSync(issuesFile)) return [];
    const saved: { issues: { code: string }[] } = JSON.parse(fs.readFileSync(issuesFile, 'utf8'));
    return saved.issues.map(({ code }) => code);
  };
  return { failures, issuesFile, logs, errors, savedCodes };
}

test('each boot failure is logged, sent as telemetry and saved for studio_status', (t) => {
  const { failures, issuesFile, logs, errors, savedCodes } = harness(t);

  failures.musicProvisionFailed(new Error('disk full'), false);
  failures.mcpCopySynced('could not update zv-mcp.exe: EPERM');
  failures.agentSessionFailed(new Error('eperm'));

  assert.deepEqual(errors.map(({ component, name, stage, class: cls }) => [component, name, stage, cls]), [
    ['electron', 'music.provision_failed', 'boot', 'music_provision_failed'],
    ['electron', 'agent.mcp_copy_failed', 'boot', 'mcp_copy_failed'],
    ['electron', 'agent.session_write_failed', 'boot', 'agent_session_write_failed'],
  ]);
  assert.equal(logs.length, 3);
  assert.deepEqual(savedCodes(), ['music_provision_failed', 'mcp_copy_failed', 'agent_session_write_failed']);
  assert.match(fs.readFileSync(issuesFile, 'utf8'), /"message":"Error: disk full"/);
});

test('a music copy cancelled with its boot attempt is not a failure', (t) => {
  const { failures, logs, errors, savedCodes } = harness(t);
  failures.musicProvisionFailed(new Error('aborted'), true);
  assert.deepEqual([logs, errors, savedCodes()], [[], [], []]);
});

test('an issue goes away once its step works, and the others stay', (t) => {
  const { failures, savedCodes } = harness(t);
  failures.musicProvisionFailed(new Error('disk full'), false);
  failures.mcpCopySynced('could not update zv-mcp.exe: EPERM');
  failures.agentSessionFailed(new Error('eperm'));

  failures.mcpCopySynced(null);
  failures.agentSessionPublished();
  assert.deepEqual(savedCodes(), ['music_provision_failed']);
});

test('reset removes the issues an earlier run left on disk', (t) => {
  const { failures, issuesFile } = harness(t);
  fs.writeFileSync(issuesFile, '{"version":1,"issues":[{"code":"mcp_copy_failed","message":"old"}]}');
  failures.reset();
  assert.equal(fs.existsSync(issuesFile), false);
});

test('a full disk that also blocks the issues file does not stop the boot', (t) => {
  const { failures, issuesFile, logs, errors } = harness(t);
  fs.mkdirSync(issuesFile);
  failures.agentSessionFailed(new Error('ENOSPC'));
  assert.equal(errors.length, 1);
  assert.match(logs[1], /could not save the boot issues/);
});
