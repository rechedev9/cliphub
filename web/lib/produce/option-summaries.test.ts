import test from 'node:test';
import assert from 'node:assert/strict';
import {
  affiliateSummary,
  brandSummary,
  cardsSummary,
  overlaysSummary,
  shortOptionBlocks,
  textsSummary,
} from './option-summaries.ts';
import { defaultShortSettings } from './short-draft.ts';

const base = { ...defaultShortSettings([]).editConfig, centeredKillfeed: false };

test('a Short of one player with kills and deaths blocks no option', () => {
  assert.deepEqual(shortOptionBlocks({ multiPov: false, deathReel: false, hasKills: true, hasDeaths: true }), {});
});

test('every option the match or the current choice rules out carries a reason', () => {
  const several = shortOptionBlocks({ multiPov: true, deathReel: false, hasKills: true, hasDeaths: false });
  assert.deepEqual(Object.keys(several).sort(), ['cards', 'pre-roll', 'source']);
  const deaths = shortOptionBlocks({ multiPov: false, deathReel: true, hasKills: true, hasDeaths: true });
  assert.deepEqual(Object.keys(deaths).sort(), ['delivery', 'pre-roll']);
  const onlyDeaths = shortOptionBlocks({ multiPov: false, deathReel: true, hasKills: false, hasDeaths: true });
  assert.deepEqual(Object.keys(onlyDeaths).sort(), ['delivery', 'pre-roll', 'source']);
});

test('a row names what the video will carry, not a setting the format drops', () => {
  assert.equal(overlaysSummary({ ...base, verticalHud: true, centeredKillfeed: true, deathReel: true }), overlaysSummary(base));
  assert.equal(overlaysSummary({ ...base, victimReplay: true, deathReel: true }), overlaysSummary(base));
  assert.equal(cardsSummary({ ...base, coverCard: 'resumen', coverStrategy: 'no-cover' }), cardsSummary(base));
  assert.match(overlaysSummary({ ...base, verticalHud: true }), /HUD vertical · Kill feed centrada/);
  assert.match(textsSummary({ ...base, playBadges: true, overlayLanguage: 'en' }), /Insignias · Textos en inglés/);
});

test('a card or a banner that replaces another one is the only one named', () => {
  assert.equal(cardsSummary({ ...base, statsCard: true, endCard: 'resumen' }), 'Carta final');
  assert.equal(brandSummary({ ...base, brandBanner: true, keyDropStyle: 'classic' }), brandSummary(base));
});

test('an affiliate banner without a valid code says so in its row', () => {
  assert.equal(affiliateSummary({ ...base, keyDropFamily: 'KEYDROP', keyDropStyle: 'classic', keyDropCode: '' }), 'Falta tu código');
  assert.match(affiliateSummary({ ...base, keyDropFamily: 'KEYDROP', keyDropStyle: 'classic', keyDropCode: 'tunick' }), /TUNICK/);
});
