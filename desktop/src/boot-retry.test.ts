import assert from 'node:assert/strict';
import test from 'node:test';
import { reportBlockedRetry } from './boot-retry.ts';
import type { TelemetryErrorInput } from './telemetry-client.ts';

test('a blocked Reintentar names the processes, the next step and sends telemetry', () => {
  const logs: string[] = [];
  const errors: TelemetryErrorInput[] = [];

  const notice = reportBlockedRetry(['zv-orchestrator.exe (PID 1000)'], {
    logLine: (text) => logs.push(text),
    recordError: (input) => errors.push(input),
  });

  assert.match(notice.message, /zv-orchestrator\.exe \(PID 1000\)/);
  assert.match(notice.hint, /Administrador de tareas/);
  assert.match(notice.hint, /Reintentar/);
  assert.match(logs.join(''), /retry deferred.*zv-orchestrator\.exe/);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].name, 'desktop.boot_retry_blocked');
  assert.equal(errors[0].class, 'retry_blocked');
  assert.equal(errors[0].stage, 'boot');
});

test('a blocked Reintentar with no named process still tells the user what to do', () => {
  const notice = reportBlockedRetry([], { logLine: () => {}, recordError: () => {} });

  assert.match(notice.message, /no se pudieron cerrar/);
  assert.match(notice.hint, /Administrador de tareas/);
});
