import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftCards } from './draft-cards.ts';
import { listStudioDrafts, pruneOrphanDrafts } from './drafts.ts';

function memoryStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    has(key: string) {
      return map.has(key);
    },
  };
}

test('listStudioDrafts collects and sorts short, summary, full-demo, and stream drafts newest first', () => {
  const session = memoryStorage({
    'cliphub.short-draft.v1.job-a': JSON.stringify({ savedAt: 1000 }),
    'cliphub.short-draft.v1.job-b.resumen': JSON.stringify({ savedAt: 3000 }),
    'unrelated-key': 'ignored',
  });
  const local = memoryStorage({
    'cliphub.full-demo.draft.v1:job-c': JSON.stringify({ freeze: 2 }),
    'cliphub.stream-draft.stream-1': JSON.stringify({ savedAt: '2026-12-06T12:00:00Z' }),
  });

  const drafts = listStudioDrafts({ session, local });
  assert.equal(drafts.length, 4);
  assert.equal(drafts[0]?.kind, 'stream');
  assert.equal(drafts[0]?.id, 'stream-1');
  assert.equal(drafts[1]?.kind, 'summary');
  assert.equal(drafts[1]?.id, 'job-b');
  assert.equal(drafts[1]?.href, '/videos-largos/job-b?video=resumen');
  assert.equal(drafts[2]?.kind, 'short');
  assert.equal(drafts[2]?.id, 'job-a');
  assert.equal(drafts[2]?.href, '/shorts/job-a');
  assert.equal(drafts[3]?.kind, 'full-demo');
  assert.equal(drafts[3]?.id, 'job-c');
  assert.equal(drafts[3]?.href, '/videos-largos/job-c');
});

test('pruneOrphanDrafts removes only drafts whose demo or stream no longer exists', () => {
  const session = memoryStorage({
    'cliphub.short-draft.v1.live-job': JSON.stringify({ savedAt: 1000 }),
    'cliphub.short-draft.v1.gone-job': JSON.stringify({ savedAt: 2000 }),
  });
  const local = memoryStorage({
    'cliphub.full-demo.draft.v1:live-job': JSON.stringify({}),
    'cliphub.full-demo.draft.v1:deleted-job': JSON.stringify({}),
    'cliphub.stream-draft.live-stream': JSON.stringify({ savedAt: '2026-12-06T12:00:00Z' }),
    'cliphub.stream-draft.gone-stream': JSON.stringify({ savedAt: '2026-12-06T12:00:00Z' }),
  });

  const removed = pruneOrphanDrafts({
    validDemoIds: new Set(['live-job']),
    validStreamIds: new Set(['live-stream']),
    storages: {
      session,
      local,
    },
  });

  assert.deepEqual(removed.sort(), [
    'cliphub.full-demo.draft.v1:deleted-job',
    'cliphub.short-draft.v1.gone-job',
    'cliphub.stream-draft.gone-stream',
  ]);
  assert.equal(session.has('cliphub.short-draft.v1.live-job'), true);
  assert.equal(local.has('cliphub.full-demo.draft.v1:live-job'), true);
  assert.equal(local.has('cliphub.stream-draft.live-stream'), true);
});

test('draft cards preserve different formats of one POV and link back to each editor', () => {
  const drafts = listStudioDrafts({
    session: memoryStorage({
      'cliphub.short-draft.v1.one': '{"savedAt":200}',
      'cliphub.short-draft.v1.one.resumen': '{"savedAt":100}',
    }),
    local: memoryStorage({
      'cliphub.full-demo.draft.v1:one': '{}',
      'cliphub.stream-draft.vod': '{"savedAt":300}',
    }),
  });
  const cards = draftCards({
    drafts,
    matches: [{ id: 'one', map: 'de_ancient', player: 'sh1ro' }],
    streams: [{ id: 'vod', title: 'Directo', probe: { duration_seconds: 182 } }],
  });
  assert.deepEqual(cards.map(({ kindLabel, title, href }) => [kindLabel, title, href]), [
    ['Clips de stream', 'Directo', '/streams/vod'],
    ['Short', 'Ancient · sh1ro', '/shorts/one'],
    ['Resumen', 'Ancient · sh1ro', '/videos-largos/one?video=resumen'],
    ['Demo completa', 'Ancient · sh1ro', '/videos-largos/one'],
  ]);
  assert.equal(cards[0]?.videoUrl, '/api/streams/vod/source');
  assert.equal(cards[2]?.map, 'de_ancient');
  assert.equal(draftCards({ drafts, matches: [], streams: undefined }).length, 1);
  assert.equal(draftCards({ drafts, matches: undefined, streams: [] }).length, 3);
  assert.deepEqual(draftCards({ drafts, matches: [], streams: [] }), []);
});
