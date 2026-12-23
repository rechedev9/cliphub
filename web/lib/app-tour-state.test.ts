import test from 'node:test';
import assert from 'node:assert/strict';
import { appTourSnapshot, closeAppTour, openAppTour, resetAppTour, subscribeToAppTour } from './app-tour-state.ts';

test('app tour: the guide stays closed until asked and notifies only on real changes', () => {
  resetAppTour();
  assert.equal(appTourSnapshot().open, false);
  let calls = 0;
  const unsubscribe = subscribeToAppTour(() => {
    calls += 1;
  });
  openAppTour(2);
  assert.deepEqual(appTourSnapshot(), { open: true, chapter: 2 });
  openAppTour(2);
  assert.equal(calls, 1);
  closeAppTour();
  assert.deepEqual(appTourSnapshot(), { open: false, chapter: 2 });
  assert.equal(calls, 2);
  unsubscribe();
  resetAppTour();
});
