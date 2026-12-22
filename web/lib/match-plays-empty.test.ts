import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MATCH_PLAYS_ANALYZING_DESCRIPTION,
  MATCH_PLAYS_ANALYZING_TITLE,
  matchPlanReady,
  matchPlaysEmptySentence,
} from './match-plays-empty.ts';

test('pending parse copy never reads as Sin jugadas destacables', () => {
  assert.match(MATCH_PLAYS_ANALYZING_TITLE, /Analizando/);
  assert.match(MATCH_PLAYS_ANALYZING_DESCRIPTION, /jugadas aparecerán/);
  assert.equal(/Sin jugadas|destacables|Prueba con otra/i.test(MATCH_PLAYS_ANALYZING_TITLE), false);
  assert.equal(/Sin jugadas|destacables|Prueba con otra/i.test(MATCH_PLAYS_ANALYZING_DESCRIPTION), false);
});

test('the empty sentence names the player, and never one of several', () => {
  assert.match(matchPlaysEmptySentence(['donk']), /^donk no tiene jugadas/);
  assert.match(matchPlaysEmptySentence(['']), /^Este jugador/);
  assert.match(matchPlaysEmptySentence(['donk', 'sh1ro']), /^Estos jugadores/);
});

test('matchPlanReady treats unknown status as ready for fixtures', () => {
  const cases: { name: string; status: string | undefined; want: boolean }[] = [
    { name: 'undefined fixture', status: undefined, want: true },
    { name: 'parsed', status: 'parsed', want: true },
    { name: 'done', status: 'done', want: true },
    { name: 'scanned', status: 'scanned', want: false },
    { name: 'parsing', status: 'parsing', want: false },
  ];
  for (const { name, status, want } of cases) {
    assert.equal(matchPlanReady(status), want, name);
  }
});
