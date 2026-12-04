import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const desktopVersion = JSON.parse(readFileSync(join(repo, 'desktop', 'package.json'), 'utf8')).version;
const releaseNotes = readFileSync(join(repo, 'web', 'lib', 'release-notes.ts'), 'utf8');

test('release notes include an entry for the Studio version this release builds', () => {
  const expected = `version: '${desktopVersion}'`;
  assert.ok(
    releaseNotes.includes(expected),
    `web/lib/release-notes.ts must include an entry with ${expected}`,
  );
});
