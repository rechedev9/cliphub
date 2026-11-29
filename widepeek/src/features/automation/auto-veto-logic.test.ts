import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chooseVetoTarget, isCaptainForMatch } from './auto-veto-logic.ts';

test('chooseVetoTarget bans the lowest priority available map', () => {
  const candidates = [
    { key: 'de_mirage', label: 'Mirage' },
    { key: 'de_nuke', label: 'Nuke' },
    { key: 'de_vertigo', label: 'Vertigo' },
  ];
  const priority = ['de_mirage', 'de_inferno', 'de_nuke', 'de_vertigo'];
  const target = chooseVetoTarget(candidates, priority, 'ban');
  assert.equal(target?.key, 'de_vertigo');
});

test('chooseVetoTarget picks the highest priority available server', () => {
  const candidates = [
    { key: 'Sweden', label: 'Sweden' },
    { key: 'Germany', label: 'Germany' },
    { key: 'France', label: 'France' },
  ];
  const priority = ['Germany', 'Netherlands', 'France', 'Sweden'];
  const target = chooseVetoTarget(candidates, priority, 'pick');
  assert.equal(target?.key, 'Germany');
});

test('chooseVetoTarget bans unknown maps before ranked preferences', () => {
  const candidates = [
    { key: 'de_mirage', label: 'Mirage' },
    { key: 'de_mills', label: 'Mills' },
  ];
  const target = chooseVetoTarget(candidates, ['de_mirage', 'de_nuke'], 'ban');
  assert.equal(target?.key, 'de_mills');
});

test('isCaptainForMatch matches either faction leader strictly', () => {
  assert.equal(isCaptainForMatch('u1', 'u1', 'u2'), true);
  assert.equal(isCaptainForMatch('u2', 'u1', 'u2'), true);
  assert.equal(isCaptainForMatch('u3', 'u1', 'u2'), false);
  assert.equal(isCaptainForMatch(null, 'u1', 'u2'), false);
});
