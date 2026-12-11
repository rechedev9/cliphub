import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import {
  EQUIPMENT_ICON_NAMES,
  equipmentIconForWeapon,
  equipmentIconUrl,
  isEquipmentIconName,
  isRadarLayer,
  engineMapName,
  mapCoverUrl,
  radarImageUrl,
} from './game-assets.ts';
import { prettyMapName } from '../format.ts';

test('radarImageUrl and equipmentIconUrl point at the Studio routes', () => {
  assert.equal(radarImageUrl('de_nuke'), '/api/maps/de_nuke/radar?layer=upper');
  assert.equal(radarImageUrl('de_nuke', 'lower'), '/api/maps/de_nuke/radar?layer=lower');
  assert.equal(equipmentIconUrl('m4a1_silencer'), '/api/equipment/m4a1_silencer/icon');
  assert.ok(isRadarLayer('lower'));
  assert.ok(!isRadarLayer('middle'));
});

test('every known icon name passes the orchestrator name rule', () => {
  for (const name of EQUIPMENT_ICON_NAMES) assert.ok(isEquipmentIconName(name), name);
  for (const bad of ['AK47', '../x', 'knife__x', '_ak', 'a'.repeat(41)]) assert.ok(!isEquipmentIconName(bad), bad);
});

test('equipmentIconForWeapon maps tactical event weapons to icons', () => {
  const cases: [string | undefined, string | null][] = [
    ['ak47', 'ak47'],
    ['weapon_m4a1_silencer', 'm4a1_silencer'],
    ['m4a1', 'm4a1'],
    ['hkp2000', 'hkp2000'],
    ['incgrenade', 'incgrenade'],
    ['inferno', 'inferno'],
    ['Kevlar Vest', 'kevlar'],
    ['Kevlar + Helmet', 'assaultsuit'],
    ['Defuse Kit', 'defuser'],
    ['knife_karambit', 'knife_karambit'],
    ['knife_some_future_skin', 'knife'],
    ['taser', 'taser'],
    ['c4', 'c4'],
    ['world', 'world'],
    ['unknown', null],
    [undefined, null],
  ];
  for (const [weapon, want] of cases) assert.equal(equipmentIconForWeapon(weapon), want, String(weapon));
});

test('engineMapName takes engine and display names and drops what the map routes refuse', () => {
  assert.equal(engineMapName('de_mirage'), 'de_mirage');
  assert.equal(engineMapName('Mirage'), 'de_mirage');
  assert.equal(engineMapName('Dust 2'), 'de_dust2');
  assert.equal(engineMapName('Office'), 'cs_office');
  assert.equal(engineMapName('Thera'), 'de_thera');
  assert.equal(engineMapName(''), undefined);
  assert.equal(engineMapName('Unknown'), undefined);
});

test('map covers handle FACEIT aliases and omit missing map names', () => {
  for (const name of ['Dust II', 'Dust 2', 'de_dustii', 'DE_DUST2']) {
    assert.equal(mapCoverUrl(name), '/api/maps/de_dust2/shot', name);
  }
  assert.equal(mapCoverUrl('  Cache '), '/api/maps/de_cache/shot');
  assert.equal(mapCoverUrl('cs_office'), '/api/maps/cs_office/shot');
  for (const name of ['', '  ', 'Unknown', '???']) assert.equal(mapCoverUrl(name), undefined);
});

test('every map Studio bundles a picture for resolves from the name a match shows', () => {
  const shots = readdirSync(new URL('../../../data/maps/shots/', import.meta.url)).filter((file) => file.endsWith('.webp')).map((file) => file.replace(/\.webp$/, ''));
  assert.ok(shots.length > 0);
  for (const engine of shots) {
    const shown = prettyMapName(engine);
    assert.equal(engineMapName(shown), engine, shown);
    assert.equal(mapCoverUrl(shown), `/api/maps/${engine}/shot`, shown);
    assert.equal(mapCoverUrl(engine), mapCoverUrl(shown), engine);
  }
});
