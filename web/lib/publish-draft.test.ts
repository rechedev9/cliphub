import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLISH_DRAFTS_STORAGE_KEY,
  clearPublishDraft,
  loadPublishDraft,
  savePublishDraft,
  type EditablePublishDraft,
  type PublishDraftStorage,
} from './publish-draft.ts';

function memoryStorage(initial: Record<string, string> = {}): PublishDraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
  };
}

test('publish draft round-trips by video id and artifact revision', () => {
  const storage = memoryStorage();
  const draft: EditablePublishDraft = {
    choice: 'Plantilla A',
    title: 'Mi título editado',
    description: 'Descripción editada',
    tagsText: 'cs2, mirage, clutch',
  };

  savePublishDraft({
    videoId: 'video-1',
    artifactRevision: 'rev-1',
    draft,
    savedAt: 1000,
    storage,
  });

  assert.deepEqual(
    loadPublishDraft({ videoId: 'video-1', artifactRevision: 'rev-1', storage }),
    draft,
  );
  assert.equal(
    loadPublishDraft({ videoId: 'video-1', artifactRevision: 'rev-2', storage }),
    null,
  );
  assert.equal(
    loadPublishDraft({ videoId: 'video-1', storage }),
    null,
  );
});

test('publish draft supports empty artifact revision and overwrites on choice switch', () => {
  const storage = memoryStorage();
  savePublishDraft({
    videoId: 'video-2',
    draft: { choice: 'Opción 1', title: 'Uno', description: 'Desc 1', tagsText: 'a' },
    savedAt: 1000,
    storage,
  });
  savePublishDraft({
    videoId: 'video-2',
    draft: { choice: 'Opción 2', title: 'Dos', description: 'Desc 2', tagsText: 'b' },
    savedAt: 2000,
    storage,
  });

  assert.deepEqual(
    loadPublishDraft({ videoId: 'video-2', storage }),
    { choice: 'Opción 2', title: 'Dos', description: 'Desc 2', tagsText: 'b' },
  );
  assert.equal(
    loadPublishDraft({ videoId: 'video-2', artifactRevision: 'rev-1', storage })?.title,
    'Dos',
    'a draft saved before Shorts carried a revision stays',
  );
});

test('publish draft store stays bounded to newest 30 videos and clears cleanly', () => {
  const storage = memoryStorage();
  for (let index = 0; index < 35; index += 1) {
    savePublishDraft({
      videoId: `video-${index}`,
      artifactRevision: 'rev',
      draft: { choice: undefined, title: `Title ${index}`, description: '', tagsText: '' },
      savedAt: index + 1,
      storage,
    });
  }

  for (let index = 0; index < 5; index += 1) {
    assert.equal(loadPublishDraft({ videoId: `video-${index}`, artifactRevision: 'rev', storage }), null);
  }
  assert.deepEqual(
    loadPublishDraft({ videoId: 'video-34', artifactRevision: 'rev', storage }),
    { choice: undefined, title: 'Title 34', description: '', tagsText: '' },
  );

  clearPublishDraft({ videoId: 'video-34', storage });
  assert.equal(loadPublishDraft({ videoId: 'video-34', artifactRevision: 'rev', storage }), null);
  assert.ok(storage.data.has(PUBLISH_DRAFTS_STORAGE_KEY));
});

test('publish draft handles SSR, unavailable storage and corrupt JSON safely', () => {
  assert.equal(loadPublishDraft({ videoId: 'video-1', storage: null }), null);
  assert.doesNotThrow(() =>
    savePublishDraft({
      videoId: 'video-1',
      draft: { choice: undefined, title: 'T', description: 'D', tagsText: '' },
      storage: null,
    }),
  );

  const throwingStorage: PublishDraftStorage = {
    getItem(): string | null {
      throw new Error('blocked');
    },
    setItem(): void {
      throw new Error('quota');
    },
    removeItem(): void {
      throw new Error('blocked');
    },
  };
  assert.equal(loadPublishDraft({ videoId: 'video-1', storage: throwingStorage }), null);
  assert.doesNotThrow(() =>
    savePublishDraft({
      videoId: 'video-1',
      draft: { choice: undefined, title: 'T', description: 'D', tagsText: '' },
      storage: throwingStorage,
    }),
  );

  const corrupt = memoryStorage({ [PUBLISH_DRAFTS_STORAGE_KEY]: '{not-json' });
  assert.equal(loadPublishDraft({ videoId: 'video-1', storage: corrupt }), null);
});
