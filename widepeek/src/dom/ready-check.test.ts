import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  evaluateModalContextChain,
  hasReadyCheckSignal,
  isExcludedReadyContext,
  looksLikeModalClass,
} from './ready-check.ts';

test('isExcludedReadyContext refuses cookie, invite and friend dialogs', () => {
  assert.equal(isExcludedReadyContext('We use cookies. Accept'), true);
  assert.equal(isExcludedReadyContext('jaime_cs invited you to their party Accept'), true);
  assert.equal(isExcludedReadyContext('Te han enviado una invitación de grupo Aceptar'), true);
  assert.equal(isExcludedReadyContext('Friend request from jaime_cs Accept'), true);
  assert.equal(isExcludedReadyContext('jaime_cs requested to join your team Accept'), true);
});

test('isExcludedReadyContext lets a match ready dialog through in any language', () => {
  assert.equal(isExcludedReadyContext('Match ready 0:12 Accept'), false);
  assert.equal(isExcludedReadyContext('Partida lista 0:12 Aceptar'), false);
  assert.equal(isExcludedReadyContext('Match bereit Akzeptieren'), false);
});

test('looksLikeModalClass spots overlay containers by class name', () => {
  assert.equal(looksLikeModalClass('MatchCheckInModal__Container-sc-1'), true);
  assert.equal(looksLikeModalClass('FuseModalPortal'), true);
  assert.equal(looksLikeModalClass('styles__Overlay-abc'), true);
  assert.equal(looksLikeModalClass('Header__Nav'), false);
});

test('hasReadyCheckSignal needs a match word, player count, or countdown in the dialog', () => {
  assert.equal(hasReadyCheckSignal('Match ready Accept'), true);
  assert.equal(hasReadyCheckSignal('Partida lista Aceptar'), true);
  assert.equal(hasReadyCheckSignal('Матч найден Принять'), true);
  assert.equal(hasReadyCheckSignal('0:12 Accept'), true);
  assert.equal(hasReadyCheckSignal('8/10 Aceptar'), true);
  assert.equal(hasReadyCheckSignal('Party lobby Ready'), false);
  assert.equal(hasReadyCheckSignal('New rules, please review. Accept'), false);
});

test('evaluateModalContextChain keeps walking past small inner modal wrappers', () => {
  assert.equal(evaluateModalContextChain(['ACEPTAR', 'Partida lista 0:25 ACEPTAR']), true);
  assert.equal(evaluateModalContextChain(['Accept', 'We use cookies. Match your preferences. Accept']), false);
  assert.equal(evaluateModalContextChain(['ACEPTAR']), false);
});
