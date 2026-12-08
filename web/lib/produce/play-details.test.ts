import assert from 'node:assert/strict';
import test from 'node:test';
import type { Play } from '../api/types.ts';
import { formatPlayScore, playDescription, scoreComponentLabel } from './play-details.ts';

const base: Play = { id: 's', matchId: 'm', label: 's', kind: 'highlight', round: 4, kills: 3, weapon: 'AWP' };

test('the description names the clutch result, the kill types and the win chance swing', () => {
  assert.equal(
    playDescription({ ...base, clutchVs: 3, clutchWon: true, reasons: ['clutch', 'fast_triple', 'noscope'], winProbSwing: 0.456 }),
    '3 kills · AWP · Clutch 1v3 ganado · Triple en 10 s · Noscope · +46 % de opciones de ganar la ronda',
  );
  assert.equal(playDescription({ ...base, clutchVs: 2, clutchWon: false }), '3 kills · AWP · Clutch 1v2 perdido');
  assert.equal(playDescription({ ...base, clutchVs: 1 }), '3 kills · AWP · Clutch 1v1', 'an older plan has no result');
});

test('the description names entry, retake, eco win, flick and decisive round plays with real kill span', () => {
  assert.equal(
    playDescription({ ...base, killSpanSeconds: 4.2, reasons: ['fast_triple', 'decisive_round', 'entry', 'retake', 'eco_win', 'flick', 'rifle'] }),
    '3 kills · AWP · Triple en 4,2 s · Ronda decisiva · Entry · Retake · Eco ganada · Flick',
  );
  assert.equal(formatPlayScore(0.824), '82/100');
  assert.equal(scoreComponentLabel('win_prob_swing'), 'Impacto en la ronda');
});
