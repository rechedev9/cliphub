import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASE_NOTES, unseenReleaseNotes } from '../../web/lib/release-notes.ts';

test('release notes: the catalog reaches the version that ships', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const newest = RELEASE_NOTES[0].version;
  assert.equal(
    unseenReleaseNotes(newest, version).length > 0 || RELEASE_NOTES.some((entry) => entry.version === version),
    true,
    `add the notes of ${version} to web/lib/release-notes.ts`,
  );
});
