import test from 'node:test';
import assert from 'node:assert/strict';
import { unseenReleaseNotes } from './release-notes.ts';

const ENTRIES = [
  { version: '5.50.0', items: [] },
  { version: '5.49.0', items: [] },
  { version: '5.48.0', items: [] },
];
const versions = (running: string, seen: string | null): string[] =>
  unseenReleaseNotes(running, seen, ENTRIES).map((entry) => entry.version);

test('release notes: show every version between the last seen one and the installed one', () => {
  assert.deepEqual(versions('5.49.0', null), ['5.49.0', '5.48.0']);
  assert.deepEqual(versions('5.50.0', '5.48.0'), ['5.50.0', '5.49.0']);
  assert.deepEqual(versions('5.49.0', '5.49.0'), []);
  assert.deepEqual(versions('5.48.0', '5.50.0'), []);
  assert.deepEqual(versions('5.100.0', '5.49.0'), ['5.50.0']);
});
