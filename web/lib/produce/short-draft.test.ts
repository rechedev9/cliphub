import test from 'node:test';
import assert from 'node:assert/strict';
import { preRolledSelection } from './pre-roll.ts';
import { estimatedSelectionSeconds } from './short-selection.ts';
import { bestPlayIds, clearShortDraft, defaultShortSettings, loadShortDraft, parseShortDraft, saveShortDraft, shortPresetSettings, shortDraftKey, summaryDraftId } from './short-draft.ts';

const defaults = defaultShortSettings([]);
const draft = { ...defaults, version: 1, selectedIds: ['r1', 'r2'], musicDecided: true };
test('Phonk Edit suggests a track once and respects silence or a custom track', () => {
  const suggested = shortPresetSettings(defaults, 'phonk-edit');
  assert.equal(suggested.songId, 'pressao-do-grave');
  assert.equal(suggested.editConfig?.killEffect, 'velocity');
  assert.equal(suggested.editConfig?.transition, 'zoom-whip');
  assert.equal(shortPresetSettings(draft, 'phonk-edit').songId, undefined);
  assert.equal(shortPresetSettings({ ...draft, songId: 'custom' }, 'phonk-edit').musicVolume, undefined);
  assert.deepEqual(shortPresetSettings(defaults, 'clean-pov-60'), { variant: 'clean-pov-60' });
});

test('leaving Phonk Edit undoes only suggestions that have not been edited', () => {
  const active = { ...defaults, ...shortPresetSettings(defaults, 'phonk-edit') };
  const restored = parseShortDraft({ ...active, version: 1 }, new Set<string>());
  assert.ok(restored);
  const clean = shortPresetSettings(restored, 'clean-pov-60');
  assert.equal(clean.songId, null);
  assert.deepEqual(clean.editConfig, defaults.editConfig);
  const custom = shortPresetSettings({ ...active, songId: 'custom' }, 'clean-pov-60');
  assert.equal(custom.songId, undefined);
});

test('Redline switches from Phonk without inheriting zoom and restores explicit choices on exit', () => {
  const previous = { ...defaults, editConfig: { ...defaults.editConfig, killEffect: 'shake' as const } };
  const active = { ...previous, ...shortPresetSettings(previous, 'phonk-edit') };
  const red = { ...active, ...shortPresetSettings(active, 'redline') };
  assert.equal(red.songId, 'tropa-na-bruma');
  assert.equal(red.editConfig.killEffect, 'velocity');
  assert.equal(red.editConfig.transition, 'cut');
  const saved = parseShortDraft({ ...red, version: 1 }, new Set<string>());
  assert.ok(saved);
  assert.deepEqual(shortPresetSettings(saved, 'clean-pov-60').editConfig, previous.editConfig);
  assert.equal(shortPresetSettings({ ...active, songId: 'custom' }, 'redline').songId, undefined);
  assert.equal(shortPresetSettings(draft, 'redline').songId, undefined);
});

test('Cinema keeps a custom song and resets Phonk zoom', () => {
  const phonk = { ...defaults, ...shortPresetSettings(defaults, 'phonk-edit'), songId: 'custom' };
  const cinema = { ...phonk, ...shortPresetSettings(phonk, 'redline-cinema') };
  assert.equal(cinema.songId, 'custom');
  assert.equal(cinema.editConfig.transition, 'cut');
  assert.equal(cinema.editConfig.killEffect, 'velocity');
});

test('Parallax intensity changes preserve music, capture rate and explicit edits', () => {
  const active = { ...defaults, ...shortPresetSettings(defaults, 'parallax') };
  assert.equal(active.songId, 'tropa-na-bruma');
  assert.equal(active.editConfig.killEffect, 'velocity');
  assert.equal(active.editConfig.transition, 'cut');
  const custom = { ...active, songId: 'custom', editConfig: { ...active.editConfig, capture120Fps: true } };
  for (const variant of ['parallax-soft', 'parallax-max']) {
    assert.deepEqual(shortPresetSettings(custom, variant), { variant });
    assert.equal(shortPresetSettings(draft, variant).songId, undefined);
  }
});

const validIds = new Set(['r1']);

test('rejects incompatible versions and malformed selection containers', () => {
  for (const raw of [null, 'bad', [], { ...draft, version: 2 }, { ...draft, selectedIds: 'r1' }]) {
    assert.equal(parseShortDraft(raw, validIds), null);
  }
});

test('filters missing/duplicate ids without losing the other decisions or an intentional empty selection', () => {
  const restored = parseShortDraft({ ...draft, selectedIds: ['r1', 'r1', 'missing', null] }, validIds);
  assert.deepEqual(restored?.selectedIds, ['r1']);
  assert.equal(restored?.musicDecided, true);
  for (const selectedIds of [[], ['missing']]) {
    const empty = parseShortDraft({ ...draft, selectedIds }, validIds);
    assert.deepEqual(empty?.selectedIds, []);
    assert.equal(empty?.musicDecided, true);
  }
});

test('validates edit fields and strips Full Demo data before forcing the Short format', () => {
  const restored = parseShortDraft({ ...draft, editConfig: {
    format: 'landscape-16x9', fullDemo: { invalid: true }, matchRecap: true, nativeHud: true,
    voiceComms: true, overlayTheme: 'neon-violet', intro: 'true', killEffect: 'unknown', introText: 123,
  } }, validIds);
  assert.equal(restored?.editConfig.centeredKillfeed, undefined, 'a draft keeps the kill feed it stored');
  assert.deepEqual({ ...restored?.editConfig, centeredKillfeed: true }, defaults.editConfig);
});

test('validates volumes and requires a complete music choice', () => {
  const invalid = parseShortDraft({ ...draft, songId: 'song', songTitle: null, musicVolume: -3, gameVolume: Infinity, variant: 42 }, validIds);
  assert.equal(invalid?.musicDecided, false);
  assert.equal(invalid?.songId, null);
  assert.equal(invalid?.variant, null);
  assert.equal(invalid?.musicVolume, 100);
  assert.equal(invalid?.gameVolume, 70);
  const valid = parseShortDraft({ ...draft, songId: 'song', songTitle: 'Track', musicVolume: 5, gameVolume: 0 }, validIds);
  assert.equal(valid?.songId, 'song');
  assert.equal(valid?.musicVolume, 5);
  assert.equal(valid?.gameVolume, 0);
});

test('storage round-trip is scoped to a match, corrupt JSON is ignored, and clearing removes the draft', (t) => {
  const values = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { sessionStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  saveShortDraft('match-a', { ...defaults, selectedIds: ['r1'] });
  assert.deepEqual(loadShortDraft('match-a', validIds)?.selectedIds, ['r1']);
  assert.equal(loadShortDraft('match-b', validIds), null);
  values.set(shortDraftKey('match-b'), '{invalid');
  assert.equal(loadShortDraft('match-b', validIds), null);
  clearShortDraft('match-a');
  assert.equal(loadShortDraft('match-a', validIds), null);
});

test('storage helpers tolerate an unavailable browser', () => {
  assert.equal(loadShortDraft('match', validIds), null);
  assert.doesNotThrow(() => saveShortDraft('match', defaults));
  assert.doesNotThrow(() => clearShortDraft('match'));
});

test('a saved death-reel draft keeps its mode', () => {
  const restored = parseShortDraft({ version: 1, selectedIds: ['death-001'], editConfig: { deathReel: true } }, new Set(['death-001']));
  assert.equal(restored?.editConfig.deathReel, true);
  assert.deepEqual(restored?.selectedIds, ['death-001']);
});

test('a player without kills opens a death reel of the deaths that fit the minute', () => {
  const deaths = [
    { id: 'death-001', matchId: 'm', kind: 'clean' as const, round: 2, kills: 0, label: 'Muerte · Ronda 2' },
    { id: 'death-002', matchId: 'm', kind: 'clean' as const, round: 5, kills: 0, label: 'Muerte · Ronda 5' },
  ];
  const settings = defaultShortSettings([], { deathPlays: deaths });
  assert.deepEqual(settings.selectedIds, ['death-001', 'death-002']);
  assert.equal(settings.editConfig.deathReel, true);
  assert.equal(settings.editConfig.killCounter, false);
  assert.equal(settings.editConfig.centeredKillfeed, undefined, 'a death reel has no kill feed');
  const many = Array.from({ length: 15 }, (_, i) => ({ ...deaths[0], id: `death-${i}`, round: i + 1, startSeconds: i * 100, endSeconds: i * 100 + 12 }));
  assert.equal(defaultShortSettings([], { deathPlays: many }).selectedIds.length, 5, 'five 12 s deaths fill the minute');
});

test('a one-player summary opens with every kill in match order and five seconds before each kill', () => {
  const kills = Array.from({ length: 30 }, (_, i) => ({
    id: `seg-${String(i + 1).padStart(3, '0')}`, matchId: 'm', kind: 'highlight' as const, round: i + 1, kills: 1 + (i % 3),
    label: `Ronda ${i + 1}`, startSeconds: i * 100, endSeconds: i * 100 + 20, score: ((i * 7) % 10) / 10,
  }));
  const summary = defaultShortSettings(kills, { summary: true, targetSeconds: 180 });
  assert.deepEqual(summary.selectedIds, kills.map((play) => play.id));
  assert.equal(summary.editConfig.preRollSeconds, 5);
  const short = defaultShortSettings(kills);
  assert.equal(short.editConfig.preRollSeconds, undefined, 'a Short keeps the 3 s of the analysis');
  assert.equal(short.selectedIds.length, 3, 'a Short still opens with the best minute');
  assert.equal(short.editConfig.centeredKillfeed, true, 'a new Short opens with the centered kill feed');
});

test('a summary draft keeps its pre-roll and capture style, apart from the Short draft of the same match', (t) => {
  const values = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { sessionStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  } } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const ids = new Set(['r1', 'r2']);
  saveShortDraft(summaryDraftId('match'), { ...defaults, selectedIds: ['r1', 'r2'], editConfig: { ...defaults.editConfig, preRollSeconds: 8, captureHud: 'clean' } });
  saveShortDraft('match', { ...defaults, selectedIds: ['r2'] });
  const summary = loadShortDraft(summaryDraftId('match'), ids);
  assert.deepEqual(summary?.selectedIds, ['r1', 'r2']);
  assert.equal(summary?.editConfig.preRollSeconds, 8);
  assert.equal(summary?.editConfig.captureHud, 'clean');
  assert.deepEqual(loadShortDraft('match', ids)?.selectedIds, ['r2']);
  const odd = parseShortDraft({ ...draft, editConfig: { preRollSeconds: 4, captureHud: 'radar' } }, validIds);
  assert.equal(odd?.editConfig.preRollSeconds, undefined);
  assert.equal(odd?.editConfig.captureHud, undefined);
});

test('restoring manual order keeps later plays first even after pruning missing segments', () => {
  const reopened = parseShortDraft({ ...draft, selectedIds: ['r3', 'r2', 'r1'], manualOrder: true }, new Set(['r1', 'r3']));
  assert.equal(reopened?.manualOrder, true);
  assert.deepEqual(reopened?.selectedIds, ['r3', 'r1']);
});

test('a saved style that lengthens every play still leaves the first pick within the minute', () => {
  const kills = Array.from({ length: 12 }, (_, i) => ({
    id: `seg-${i}`, matchId: 'm', kind: 'highlight' as const, round: i + 1, kills: 1 + (i % 4), label: `Ronda ${i + 1}`,
    startSeconds: i * 100, firstKillSeconds: i * 100 + 3, endSeconds: i * 100 + 9, score: ((i * 7) % 10) / 10,
  }));
  const plain = bestPlayIds(kills, { edit: defaults.editConfig, targetSeconds: 60 });
  const edit = { ...defaults.editConfig, preRollSeconds: 8 as const, victimReplay: true };
  const styled = bestPlayIds(kills, { edit, targetSeconds: 60 });
  const seconds = estimatedSelectionSeconds(preRolledSelection(kills, { selectedIds: new Set(styled), preRollSeconds: 8 }), { victimReplay: true });
  assert.ok(seconds <= 60, `${seconds} s`);
  assert.ok(styled.length > 0 && styled.length < plain.length);
});

test('plays the pre-roll joins are picked together and ranked by all their kills', () => {
  const play = (id: string, round: number, kills: number, at: number, score: number) => ({
    id, matchId: 'm', kind: 'highlight' as const, round, kills, label: id, score,
    startSeconds: at - 3, firstKillSeconds: at, endSeconds: at + 20,
  });
  const plays = [play('one', 1, 1, 100, 0.1), play('three', 1, 3, 126, 0.9), play('other', 2, 2, 500, 0.5)];
  const edit = { ...defaults.editConfig, preRollSeconds: 8 as const };
  assert.deepEqual(bestPlayIds(plays, { edit, targetSeconds: 60 }), ['one', 'three']);
});
