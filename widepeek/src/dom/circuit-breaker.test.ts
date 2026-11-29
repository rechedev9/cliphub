import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RouteCircuitBreaker } from './circuit-breaker.ts';

test('RouteCircuitBreaker trips when trigger threshold is exceeded within window', () => {
  let clock = 1000;
  const breaker = new RouteCircuitBreaker({
    maxTriggers: 3,
    windowMs: 1000,
    now: () => clock,
  });
  breaker.setRoute('/en/cs2/room/1');
  assert.equal(breaker.recordAndAllow(), true);
  assert.equal(breaker.recordAndAllow(), true);
  assert.equal(breaker.recordAndAllow(), true);
  assert.equal(breaker.recordAndAllow(), false);
  assert.equal(breaker.isTripped(), true);

  breaker.setRoute('/en/cs2/room/2');
  assert.equal(breaker.isTripped(), false);
  assert.equal(breaker.recordAndAllow(), true);
  clock += 1500;
  assert.equal(breaker.recordAndAllow(), true);
});
