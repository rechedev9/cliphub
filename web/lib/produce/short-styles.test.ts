import test from 'node:test';
import assert from 'node:assert/strict';
import type { Preset } from '../api/types.ts';
import { featuredStyles, styleChoices } from './short-styles.ts';

const NAMES = [
  'viral-60-clean', 'viral-aggressive-60', 'phonk-edit', 'redline', 'parallax', 'parallax-soft', 'parallax-max',
  'redline-cinema', 'clean-pov-60', 'full-hud-60',
];
const presets: Preset[] = NAMES.map((name) => ({ name, label: name, description: '', default: name === 'viral-60-clean' }));
const names = (list: Preset[]) => list.map((preset) => preset.name);

test('a style outside the four takes the last place and leaves the other three', () => {
  const four = names(featuredStyles(presets, null));
  assert.equal(four.length, 4);
  assert.deepEqual(names(featuredStyles(presets, four[3] ?? null)), four, 'one of the four changes nothing');
  assert.deepEqual(names(featuredStyles(presets, 'parallax-soft')), [...four.slice(0, 3), 'parallax-soft']);
  assert.deepEqual(names(featuredStyles(presets, 'gone')), four, 'a style this version lacks is ignored');
});

test('no featured style downloads the depth model by surprise', () => {
  assert.equal(names(featuredStyles(presets, null)).some((name) => name.startsWith('parallax')), false);
});

test('a catalog without the featured names still fills the places', () => {
  const other = presets.filter((preset) => ['redline', 'parallax', 'parallax-soft', 'clean-pov-60'].includes(preset.name));
  assert.deepEqual(names(featuredStyles(other, null)), ['redline', 'parallax', 'clean-pov-60']);
});

test('the depths of Parallax are one choice', () => {
  assert.deepEqual(names(styleChoices(presets)).filter((name) => name.startsWith('parallax')), ['parallax']);
});
