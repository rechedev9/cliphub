import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DIALOG_ABSENCE_GRACE_MS,
  DialogEpisodeTracker,
  hasMatchReadyContext,
  hasPartyInviteSignal,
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
  const first = tracker.observe(true, 0);
  assert.equal(tracker.observe(true, 400), first);
  assert.equal(tracker.observe(true, 900), first);
});

test('DialogEpisodeTracker keeps the key when the button vanishes for a moment', () => {
  const tracker = new DialogEpisodeTracker('ready');
  const first = tracker.observe(true, 0);
  assert.equal(tracker.observe(false, 100), null);
  assert.equal(tracker.observe(true, 100 + DIALOG_ABSENCE_GRACE_MS - 1), first);
});

test('DialogEpisodeTracker starts a new key after the dialog is gone past the grace', () => {
  const tracker = new DialogEpisodeTracker('ready');
  const first = tracker.observe(true, 0);
  assert.equal(tracker.observe(false, 100), null);
  const second = tracker.observe(true, 100 + DIALOG_ABSENCE_GRACE_MS);
  assert.notEqual(second, first);
});

test('DialogEpisodeTracker starts a new key right after end()', () => {
  const tracker = new DialogEpisodeTracker('party');
  const first = tracker.observe(true, 0);
  tracker.end();
  assert.notEqual(tracker.observe(true, 10), first);
});

test('hasPartyInviteSignal ignores the text of the button itself', () => {
  assert.equal(hasPartyInviteSignal('jaime_cs join party', 'Join party'), false);
  assert.equal(hasPartyInviteSignal('jaime_cs invited you to their party join', 'Join'), true);
  assert.equal(hasPartyInviteSignal('jaime_cs te invitó a su grupo unirse', 'Unirse'), true);
});

test('hasMatchReadyContext ignores the text of the button itself', () => {
  assert.equal(hasMatchReadyContext('aceptar partida', 'Aceptar partida'), false);
  assert.equal(hasMatchReadyContext('match found 0:09 accept', 'Accept'), true);
  assert.equal(hasMatchReadyContext('accept match? accept', 'Accept'), true);
});

test('isReadyUpLabel reads question marks, ellipses and spelled-out seconds', () => {
  assert.equal(isReadyUpLabel('Ready?'), true);
  assert.equal(isReadyUpLabel('Accept…'), true);
  assert.equal(isReadyUpLabel('Accept 5 sec'), true);
  assert.equal(isReadyUpLabel('Accept (10 seconds)'), true);
});

test('DialogEpisodeTracker holds off after a cancel even if the dialog is remounted', () => {
  const tracker = new DialogEpisodeTracker('ready');
  const first = tracker.observe(true, 0);
  tracker.hold(30_000);
  assert.equal(tracker.observe(true, 100), null);
  assert.equal(tracker.observe(false, 1_000), null);
  assert.equal(tracker.observe(true, 2_600), null);
  assert.equal(tracker.observe(true, 29_999), null);
  assert.equal(tracker.observe(true, 30_000), first);
});

test('DialogEpisodeTracker starts a new key after a hold once the dialog was gone past the grace', () => {
  const tracker = new DialogEpisodeTracker('party');
  const first = tracker.observe(true, 0);
  tracker.hold(30_000);
  assert.equal(tracker.observe(false, 10_000), null);
  const next = tracker.observe(true, 31_000);
  assert.notEqual(next, null);
  assert.notEqual(next, first);
});
