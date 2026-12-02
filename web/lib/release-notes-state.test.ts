import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RELEASE_NOTES_SEEN_KEY,
  closeReleaseNotes,
  markReleaseVersionSeen,
  openReleaseNotes,
  readSeenReleaseVersion,
  releaseNotesSnapshot,
  resetReleaseNotes,
  selectReleaseNotesVersion,
  serverReleaseNotesSnapshot,
  shouldAutoOpenReleaseNotes,
  subscribeToReleaseNotes,
} from './release-notes-state.ts';

function memoryStorage(seed: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

const throwingStorage: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

test('release notes: auto-opens only in Studio, after telemetry settles, for an unseen non-silent release', () => {
  const base = {
    desktop: true,
    telemetryNotice: 'settled' as const,
    currentVersion: '5.37.0',
    seen: { readable: true, version: '5.36.0' },
    entry: { version: '5.37.0' },
  };

  assert.equal(shouldAutoOpenReleaseNotes(base), true);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, seen: { readable: true, version: null } }), true);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, desktop: false }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, telemetryNotice: 'pending' }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, telemetryNotice: 'open' }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, seen: { readable: false, version: null } }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, currentVersion: null }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, currentVersion: '   ' }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, entry: null }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, entry: { version: '5.37.0', silent: true } }), false);
  assert.equal(shouldAutoOpenReleaseNotes({ ...base, seen: { readable: true, version: '5.37.0' } }), false);
});

test('release notes: readSeenReleaseVersion handles readable, empty, null, and throwing storage', () => {
  assert.deepEqual(readSeenReleaseVersion(null), { readable: false, version: null });
  assert.deepEqual(readSeenReleaseVersion(throwingStorage), { readable: false, version: null });
  assert.deepEqual(readSeenReleaseVersion(memoryStorage()), { readable: true, version: null });
  assert.deepEqual(readSeenReleaseVersion(memoryStorage({ [RELEASE_NOTES_SEEN_KEY]: '   ' })), {
    readable: true,
    version: null,
  });
  assert.deepEqual(readSeenReleaseVersion(memoryStorage({ [RELEASE_NOTES_SEEN_KEY]: '  5.37.0  ' })), {
    readable: true,
    version: '5.37.0',
  });
});

test('release notes: markReleaseVersionSeen trims, ignores empty or null, and never throws', () => {
  const storage = memoryStorage();
  markReleaseVersionSeen(storage, '   ');
  assert.equal(storage.getItem(RELEASE_NOTES_SEEN_KEY), null);

  markReleaseVersionSeen(storage, '  v5.37.0  ');
  assert.equal(storage.getItem(RELEASE_NOTES_SEEN_KEY), '5.37.0');
  assert.equal(
    shouldAutoOpenReleaseNotes({
      desktop: true,
      telemetryNotice: 'settled',
      currentVersion: 'v5.37.0',
      seen: readSeenReleaseVersion(storage),
      entry: { version: '5.37.0' },
    }),
    false,
  );

  assert.doesNotThrow(() => markReleaseVersionSeen(null, '5.37.0'));
  assert.doesNotThrow(() => markReleaseVersionSeen(throwingStorage, '5.37.0'));
});

test('release notes: store notifies only on real changes and server snapshot stays closed', () => {
  resetReleaseNotes();
  assert.deepEqual(serverReleaseNotesSnapshot(), { open: false, version: null });

  let calls = 0;
  const unsubscribe = subscribeToReleaseNotes(() => {
    calls += 1;
  });

  openReleaseNotes('5.37.0');
  assert.deepEqual(releaseNotesSnapshot(), { open: true, version: '5.37.0' });
  openReleaseNotes('5.37.0');
  assert.equal(calls, 1);

  selectReleaseNotesVersion('5.36.0');
  assert.deepEqual(releaseNotesSnapshot(), { open: true, version: '5.36.0' });
  selectReleaseNotesVersion('5.36.0');
  assert.equal(calls, 2);

  closeReleaseNotes();
  assert.deepEqual(releaseNotesSnapshot(), { open: false, version: '5.36.0' });
  closeReleaseNotes();
  assert.equal(calls, 3);

  unsubscribe();
  openReleaseNotes();
  assert.equal(calls, 3);
  resetReleaseNotes();
});
