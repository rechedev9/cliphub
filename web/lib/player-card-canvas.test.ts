import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCardRenderModel, cardInitials, cardSizeDimensions } from './player-card-canvas.ts';

test('cardSizeDimensions resolves portrait, social-4x5 and square pixel sizes', () => {
  assert.deepEqual(cardSizeDimensions('portrait'), { width: 1080, height: 1920 });
  assert.deepEqual(cardSizeDimensions('social-4x5'), { width: 1080, height: 1350 });
  assert.deepEqual(cardSizeDimensions('square'), { width: 1080, height: 1080 });
});

test('buildCardRenderModel formats post-match resumen metrics, openings, utility, Swing.Best and brand kit', () => {
  const model = buildCardRenderModel({
    card: {
      steamid64: '76561198000000001',
      name: 'donk',
      team: 'Spirit',
      role: 'entry',
      map: 'de_mirage',
      result: { own: 13, rival: 7 },
      rounds: 20,
      kills: 24,
      deaths: 10,
      rating: 1.62,
      adr: 112.4,
      kast: 80,
      hs_pct: 54.2,
      opening_kills: 6,
      utility_damage: 214,
      best_round: { round: 14, delta: 0.34, kind: 'kill' },
      faceit: { level: 10, elo: 3120 },
    },
    template: 'resumen',
    size: 'social-4x5',
    language: 'es',
    brand: { channel_name: 'MiCanal' },
    studioMark: 'ClipHub',
  });
  assert.equal(model.width, 1080);
  assert.equal(model.height, 1350);
  assert.equal(model.resultLabel, 'VICTORIA 13-7');
  assert.equal(model.map, 'MIRAGE');
  assert.equal(model.ratingText, '1.62');
  assert.equal(model.bestRoundText, 'R14 (+34%)');
  assert.equal(model.brandChannel, 'MiCanal');
  assert.equal(model.studioMark, 'ClipHub');
  assert.deepEqual(model.stats, [
    { label: 'K/D', value: '2.40' },
    { label: 'ADR', value: '112.4' },
    { label: 'KAST', value: '80%' },
    { label: 'HS', value: '54%' },
    { label: 'ENTRADAS', value: '6' },
    { label: 'UTILIDAD', value: '214' },
  ]);
});

test('cardInitials extracts initials from single and multi-word player names', () => {
  assert.equal(cardInitials('Fallen Angel'), 'FA');
  assert.equal(cardInitials('donk'), 'DO');
  assert.equal(cardInitials(''), '?');
});
