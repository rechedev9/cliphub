import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { openReleaseNotesSeen } from './release-notes-seen.ts';

function seenFile(t: import('node:test').TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-notes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'release-notes.txt');
}

test('release notes: a fresh install starts as already seen', (t) => {
  assert.equal(openReleaseNotesSeen(seenFile(t), '5.48.0', false).seen(), '5.48.0');
});

test('release notes: an updated install has nothing seen until the dialog is closed', (t) => {
  const file = seenFile(t);
  const updated = openReleaseNotesSeen(file, '5.48.0', true);
  assert.equal(updated.seen(), null);
  assert.equal(updated.markSeen(), true);
  assert.equal(openReleaseNotesSeen(file, '5.49.0', true).seen(), '5.48.0');
});
