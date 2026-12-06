import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCountryCode, resolveCountryFlag } from './country-flag-state.ts';

test('normalizes whitespace and uppercase ISO-2 codes to lowercase', () => {
  assert.equal(normalizeCountryCode(' ES '), 'es');
  assert.equal(normalizeCountryCode(undefined), '');
  assert.deepEqual(resolveCountryFlag(' ES ', null), {
    kind: 'image',
    code: 'es',
    label: 'ES',
    src: '/api/faceit/flags/es',
  });
});

test('renders fallback monogram when code fails, and resets automatically when code changes', () => {
  const failedState = resolveCountryFlag('xk', 'xk');
  assert.deepEqual(failedState, {
    kind: 'fallback',
    code: 'xk',
    label: 'XK',
  });

  const nextCountryState = resolveCountryFlag('es', 'xk');
  assert.deepEqual(nextCountryState, {
    kind: 'image',
    code: 'es',
    label: 'ES',
    src: '/api/faceit/flags/es',
  });
});

test('returns none for empty/invalid strings and fallback pill for non-ISO2 2-3 char codes', () => {
  assert.deepEqual(resolveCountryFlag(undefined, null), { kind: 'none' });
  assert.deepEqual(resolveCountryFlag('   ', null), { kind: 'none' });
  assert.deepEqual(resolveCountryFlag('gbr', null), {
    kind: 'fallback',
    code: 'gbr',
    label: 'GBR',
  });
  assert.deepEqual(resolveCountryFlag('../etc', null), { kind: 'none' });
});
