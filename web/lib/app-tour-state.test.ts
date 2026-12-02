import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appTourSnapshot,
  closeAppTour,
  openAppTour,
  reportTelemetryNotice,
  resetAppTour,
  subscribeToAppTour,
} from './app-tour-state.ts';

test('app tour: store notifies only on real changes', () => {
  resetAppTour();
  let calls = 0;
  const unsubscribe = subscribeToAppTour(() => {
    calls += 1;
  });
  openAppTour(2);
  assert.deepEqual(appTourSnapshot(), { open: true, chapter: 2, telemetryNotice: 'pending' });
  openAppTour(2);
  assert.equal(calls, 1);
  reportTelemetryNotice('settled');
  closeAppTour();
  assert.deepEqual(appTourSnapshot(), { open: false, chapter: 2, telemetryNotice: 'settled' });
  assert.equal(calls, 3);
  unsubscribe();
  resetAppTour();
});
