import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASE_NOTES } from '../../web/lib/release-notes.ts';

const BEFORE_THE_NOTES = '5.47.0';
const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('release notes: the version that ships has its notes', () => {
  const { version } = json('../package.json');
  assert.ok(
    version === BEFORE_THE_NOTES || RELEASE_NOTES.some((entry) => entry.version === version),
    `add the notes of ${version} to web/lib/release-notes.ts`,
  );
});

test('release notes: every note is translated', () => {
  const translated = json('../../web/locales/release-notes.json');
  for (const { items } of RELEASE_NOTES) {
    for (const text of items.flatMap((item) => [item.title, item.detail])) {
      assert.ok(text in translated, `translate "${text}" in web/locales/release-notes.json`);
    }
  }
});
