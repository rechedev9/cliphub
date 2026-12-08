import assert from 'node:assert/strict';
import test from 'node:test';
import { reportAgentSessionWriteFailure, reportMusicProvisionFailure } from './boot-failures.ts';
import type { TelemetryErrorInput } from './telemetry-client.ts';

test('reportMusicProvisionFailure logs and sends boot telemetry unless aborted', () => {
  const logs: string[] = [];
  const errors: TelemetryErrorInput[] = [];
  const reporter = {
    logLine: (text: string) => logs.push(text),
    recordError: (input: TelemetryErrorInput) => errors.push(input),
  };

  reportMusicProvisionFailure(new Error('disk full'), true, reporter);
  assert.equal(logs.length, 0);
  assert.equal(errors.length, 0);

  reportMusicProvisionFailure(new Error('disk full'), false, reporter);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /\[music\] provision failed/);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].component, 'electron');
  assert.equal(errors[0].name, 'music.provision_failed');
  assert.equal(errors[0].stage, 'boot');
  assert.equal(errors[0].class, 'music_provision_failed');
});

test('reportAgentSessionWriteFailure logs and sends boot telemetry', () => {
  const logs: string[] = [];
  const errors: TelemetryErrorInput[] = [];
  reportAgentSessionWriteFailure(new Error('eperm'), {
    logLine: (text: string) => logs.push(text),
    recordError: (input: TelemetryErrorInput) => errors.push(input),
  });

  assert.equal(logs.length, 1);
  assert.match(logs[0], /\[agent\] could not publish the session/);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].component, 'electron');
  assert.equal(errors[0].name, 'agent.session_write_failed');
  assert.equal(errors[0].stage, 'boot');
  assert.equal(errors[0].class, 'agent_session_write_failed');
});
