import assert from 'node:assert/strict';
import test from 'node:test';
import { isPathAvailable, type Edition } from './edition-routes.ts';
import {
  RELEASE_NOTES,
  findReleaseNote,
  releaseNoteCategoryLabel,
  releaseNotesForEdition,
} from './release-notes.ts';

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const ALL_EDITIONS: readonly Edition[] = ['desktop', 'web'];

test('release notes: catalog has unique valid semver entries with required content', () => {
  assert.ok(RELEASE_NOTES.length > 0);
  const seenVersions = new Set<string>();
  for (const entry of RELEASE_NOTES) {
    assert.match(entry.version, SEMVER_RE);
    assert.equal(seenVersions.has(entry.version), false, `duplicate version ${entry.version}`);
    seenVersions.add(entry.version);
    assert.ok(entry.headline.trim().length > 0);
    assert.ok(entry.date.trim().length > 0);
    assert.ok(entry.items.length > 0);
    for (const item of entry.items) {
      assert.ok(item.title.trim().length > 0);
      assert.ok(item.detail.trim().length > 0);
    }
  }
});

test('release notes: every item link href is available in the editions where the item appears', () => {
  for (const entry of RELEASE_NOTES) {
    for (const item of entry.items) {
      if (item.link === undefined) continue;
      const editions = item.editions ?? ALL_EDITIONS;
      for (const edition of editions) {
        assert.equal(
          isPathAvailable(item.link.href, edition),
          true,
          `${entry.version} item "${item.title}" links to ${item.link.href} which is unavailable in ${edition}`,
        );
      }
    }
  }
});

test('release notes: edition filtering keeps only matching items and drops unavailable links', () => {
  const desktopEntries = releaseNotesForEdition('desktop');
  const webEntries = releaseNotesForEdition('web');

  assert.ok(desktopEntries.length > 0);
  assert.ok(webEntries.length > 0);

  for (const [edition, entries] of [
    ['desktop', desktopEntries],
    ['web', webEntries],
  ] as const) {
    for (const entry of entries) {
      assert.ok(entry.items.length > 0);
      for (const item of entry.items) {
        if (item.editions !== undefined) {
          assert.ok(item.editions.includes(edition));
        }
        if (item.link !== undefined) {
          assert.equal(isPathAvailable(item.link.href, edition), true);
        }
      }
    }
  }

  const desktop537 = desktopEntries.find((entry) => entry.version === '5.37.0');
  const web537 = webEntries.find((entry) => entry.version === '5.37.0');
  assert.ok(desktop537 !== undefined);
  assert.ok(web537 !== undefined);
  assert.ok(desktop537.items.length > web537.items.length);
});

test('release notes: findReleaseNote matches plain, v-prefixed, and padded versions', () => {
  const expected = RELEASE_NOTES.find((entry) => entry.version === '5.37.0') ?? null;
  assert.ok(expected !== null);
  assert.equal(findReleaseNote('5.37.0'), expected);
  assert.equal(findReleaseNote('v5.37.0'), expected);
  assert.equal(findReleaseNote('  v5.37.0  '), expected);
  assert.equal(findReleaseNote('9.9.9'), null);
  assert.equal(findReleaseNote(''), null);
  assert.equal(findReleaseNote('   '), null);
  assert.equal(findReleaseNote('v'), null);
});

test('release notes: category labels map all three categories in Spanish', () => {
  assert.equal(releaseNoteCategoryLabel('new'), 'Novedad');
  assert.equal(releaseNoteCategoryLabel('improved'), 'Mejora');
  assert.equal(releaseNoteCategoryLabel('fixed'), 'Corrección');
});
