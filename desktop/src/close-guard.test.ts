import assert from 'node:assert/strict';
import test from 'node:test';
import { createCloseGuard, type CloseGuardHost } from './close-guard.ts';
import type { RunningWork } from './studio-work.ts';

interface Harness {
  host: CloseGuardHost;
  asked: RunningWork[];
  closed: number;
}

function harness(work: RunningWork | null, answer: boolean, quitting = false): Harness {
  const state: Harness = {
    asked: [],
    closed: 0,
    host: {
      quitting: () => quitting,
      runningWork: async () => work,
      confirm: async (running) => {
        state.asked.push(running);
        return answer;
      },
      closeWindow: () => {
        state.closed += 1;
      },
    },
  };
  return state;
}

function closeEvent(): { prevented: boolean; preventDefault(): void } {
  return { prevented: false, preventDefault() { this.prevented = true; } };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

test('with no work running the window closes without a question', async () => {
  const h = harness(null, false);
  const guard = createCloseGuard(h.host);
  const first = closeEvent();
  guard(first);
  await settle();
  assert.deepEqual(h.asked, []);
  assert.equal(h.closed, 1);
  const second = closeEvent();
  guard(second);
  assert.equal(second.prevented, false);
});

test('a running render asks first, and Cancelar keeps Studio open', async () => {
  const h = harness('render', false);
  const guard = createCloseGuard(h.host);
  const event = closeEvent();
  guard(event);
  await settle();
  assert.equal(event.prevented, true);
  assert.deepEqual(h.asked, ['render']);
  assert.equal(h.closed, 0);
  const again = closeEvent();
  guard(again);
  await settle();
  assert.equal(again.prevented, true);
  assert.deepEqual(h.asked, ['render', 'render']);
});

test('Cerrar igualmente closes the window once and the close is not asked again', async () => {
  const h = harness('capture', true);
  const guard = createCloseGuard(h.host);
  guard(closeEvent());
  await settle();
  assert.deepEqual(h.asked, ['capture']);
  assert.equal(h.closed, 1);
  const real = closeEvent();
  guard(real);
  assert.equal(real.prevented, false);
});

test('an update install quitting Studio does not ask a second time', async () => {
  const h = harness('render', false, true);
  const guard = createCloseGuard(h.host);
  const event = closeEvent();
  guard(event);
  await settle();
  assert.equal(event.prevented, false);
  assert.deepEqual(h.asked, []);
});

test('a second click while the first question is open does not stack a second dialog', async () => {
  let release: (answer: boolean) => void = () => {};
  const asked: RunningWork[] = [];
  const guard = createCloseGuard({
    quitting: () => false,
    runningWork: async () => 'render',
    confirm: (work) => {
      asked.push(work);
      return new Promise<boolean>((resolve) => { release = resolve; });
    },
    closeWindow: () => {},
  });
  guard(closeEvent());
  await settle();
  const second = closeEvent();
  guard(second);
  await settle();
  assert.equal(second.prevented, true);
  assert.equal(asked.length, 1);
  release(false);
});
