import assert from 'node:assert/strict';
import { test } from 'node:test';
import { faceitNoDemoMessage, faceitRoomHref } from './faceit-room-state.ts';

test('a finished or unknown-status room offers the demo steps', () => {
  assert.equal(faceitNoDemoMessage('FINISHED'), null);
  assert.equal(faceitNoDemoMessage('finished'), null);
  assert.equal(faceitNoDemoMessage(undefined), null);
  assert.equal(faceitNoDemoMessage('MANUAL_RESULT'), null);
});

test('an unfinished room says it has no demo yet, and a cancelled or aborted one says so', () => {
  for (const status of ['ONGOING', 'LIVE', 'VOTING', 'READY']) {
    assert.equal(
      faceitNoDemoMessage(status),
      'La partida aún no ha terminado y todavía no tiene demo. Vuelve cuando acabe.',
      status,
    );
  }
  assert.equal(faceitNoDemoMessage('CANCELLED'), 'La partida se canceló y no tiene demo.');
  assert.equal(faceitNoDemoMessage('ABORTED'), 'La partida se abortó y no tiene demo.');
});

test('the room link keeps the match room id as the Studio route expects', () => {
  assert.equal(
    faceitRoomHref('1-63c8199e-efe6-44b2-b2ba-be93c6570a90'),
    '/partidas/faceit/1-63c8199e-efe6-44b2-b2ba-be93c6570a90',
  );
  assert.equal(faceitRoomHref('1-a b'), '/partidas/faceit/1-a%20b');
});
