import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { recordRendererError, recordRendererFunnel, recordRendererSpan } from './desktop-telemetry.ts';

function installBridge(t: TestContext): unknown[] {
  const values: unknown[] = [];
  Object.defineProperty(globalThis, 'cliphubTelemetry', {
    configurable: true,
    value: {
      recordError: async (value: unknown) => { values.push(value); },
      recordSpan: async (value: unknown) => { values.push(value); },
      recordFunnel: async (value: unknown) => { values.push(value); },
    },
  });
  t.after(() => { Reflect.deleteProperty(globalThis, 'cliphubTelemetry'); });
  return values;
}

test('sends fixed renderer events through the desktop bridge', async (t) => {
  const values = installBridge(t);

  const error = new TypeError('broken', { cause: new Error('underlying renderer failure') });
  recordRendererError('route.error', error);
  recordRendererSpan('navigation.load', 125);
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(values.length, 2);
  const recorded = values[0] as { kind: string; name: string; message: string };
  assert.equal(recorded.kind, 'error');
  assert.equal(recorded.name, 'route.error');
  assert.match(recorded.message, /TypeError: broken/);
  assert.match(recorded.message, /Caused by: Error: underlying renderer failure/);
  assert.ok(recorded.message.includes('desktop-telemetry.test.ts'), 'keep the stack for the main-process redactor');
  assert.deepEqual(values[1], { kind: 'span', name: 'navigation.load', durationMS: 125 });

  recordRendererFunnel('funnel.video_exported');
  recordRendererFunnel('funnel.publish_prepared', 'ok');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(values[2], { kind: 'funnel', name: 'funnel.video_exported' });
  assert.deepEqual(values[3], { kind: 'funnel', name: 'funnel.publish_prepared', outcome: 'ok' });
});

test('drops non-finite and negative spans before they reach the bridge', async (t) => {
  const values = installBridge(t);

  recordRendererSpan('x', Number.NaN);
  recordRendererSpan('x', -1);
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(values, []);
});

test('does not throw in a browser without the desktop bridge', () => {
  assert.doesNotThrow(() => {
    recordRendererError('route.error', new Error('broken'));
    recordRendererSpan('navigation.load', 125);
    recordRendererFunnel('funnel.video_exported');
  });
});
