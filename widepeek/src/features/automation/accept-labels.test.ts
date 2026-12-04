import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DialogEpisodeTracker,
  isPartyAcceptLabel,
  isReadyUpLabel,
  normalizeButtonLabel,
} from './accept-labels.ts';

test('isReadyUpLabel accepts a button whose text carries the countdown', () => {
  assert.equal(isReadyUpLabel('Accept'), true);
  assert.equal(isReadyUpLabel('ACCEPT 0:08'), true);
  assert.equal(isReadyUpLabel('Accept (12s)'), true);
  assert.equal(isReadyUpLabel('  Aceptar\n 9 '), true);
  assert.equal(isReadyUpLabel('Accept match'), true);
});

test('isReadyUpLabel refuses other buttons of the dialog', () => {
  assert.equal(isReadyUpLabel('Decline'), false);
  assert.equal(isReadyUpLabel('Accept all cookies'), false);
  assert.equal(isReadyUpLabel(''), false);
});

test('isPartyAcceptLabel accepts join and accept in several languages', () => {
  assert.equal(isPartyAcceptLabel('Join'), true);
  assert.equal(isPartyAcceptLabel('Unirse'), true);
  assert.equal(isPartyAcceptLabel('Accept 0:30'), true);
  assert.equal(isPartyAcceptLabel('Decline'), false);
});

test('normalizeButtonLabel drops digits, timers and punctuation', () => {
  assert.equal(normalizeButtonLabel('Accept • 00:09'), 'accept');
});

test('DialogEpisodeTracker keeps one key while the dialog stays visible', () => {
  const tracker = new DialogEpisodeTracker('ready');
  const first = tracker.observe(true);
  assert.equal(tracker.observe(true), first);
  assert.equal(tracker.observe(true), first);
});

test('DialogEpisodeTracker starts a new key after the dialog disappears', () => {
  const tracker = new DialogEpisodeTracker('ready');
  const first = tracker.observe(true);
  assert.equal(tracker.observe(false), null);
  const second = tracker.observe(true);
  assert.notEqual(second, first);
  assert.equal(tracker.observe(true), second);
});
