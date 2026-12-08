import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { QueryClient } from '@tanstack/react-query';
import {
  applyStudioEventInvalidations,
  connectStudioEvents,
  getSseConnectedSnapshot,
  parseStudioEventPayload,
  setSseConnected,
  STUDIO_EVENTS_PATH,
  type EventSourceLike,
} from './events.ts';
import { createStudioQueryClient } from './query-client.ts';
import { studioQueryKeys } from './query-keys.ts';

class FakeEventSource implements EventSourceLike {
  readonly url: string;
  readyState = 0;
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, Set<(event: MessageEvent<string>) => void>>();

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  emit(type: string, data: string): void {
    const event = new MessageEvent<string>(type, { data });
    const set = this.listeners.get(type);
    if (set !== undefined) {
      for (const listener of set) listener(event);
    }
  }

  emitError(nextState: number): void {
    this.readyState = nextState;
    this.onerror?.(new Event('error'));
  }

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }
}

function recordInvalidations(queryClient: QueryClient): Array<readonly unknown[]> {
  const invalidated: Array<readonly unknown[]> = [];
  queryClient.invalidateQueries = async (filters) => {
    if (filters?.queryKey !== undefined) {
      invalidated.push(filters.queryKey);
    }
  };
  return invalidated;
}

function hasKey(keys: readonly (readonly unknown[])[], target: readonly unknown[]): boolean {
  const expected = JSON.stringify(target);
  return keys.some((key) => JSON.stringify(key) === expected);
}

const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;

afterEach(() => {
  setSseConnected(false);
  if (realEdition === undefined) delete process.env.NEXT_PUBLIC_CLIPHUB_EDITION;
  else process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
});

test('parseStudioEventPayload parses JSON payloads and applies fallback topic cleanly', () => {
  assert.deepEqual(
    parseStudioEventPayload(JSON.stringify({ topic: 'jobs', action: 'parsed', id: 'j-1' })),
    { topic: 'jobs', action: 'parsed', id: 'j-1', timestamp: undefined },
  );
  assert.deepEqual(
    parseStudioEventPayload('not-json', 'videos'),
    { topic: 'videos' },
  );
  assert.equal(parseStudioEventPayload('not-json'), null);
  assert.equal(parseStudioEventPayload(JSON.stringify({ topic: 'unknown' })), null);
});

test('applyStudioEventInvalidations maps SSE topics to the expected TanStack Query keys', async () => {
  const client = createStudioQueryClient();
  const invalidated = recordInvalidations(client);

  await applyStudioEventInvalidations({
    queryClient: client,
    event: { topic: 'jobs', action: 'parsed', id: 'job-42' },
  });
  assert.equal(hasKey(invalidated, studioQueryKeys.activity), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.demos.list), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.demos.detail('job-42')), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.jobs.all), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.autopilot.matches), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.storage.all), true);

  invalidated.length = 0;
  await applyStudioEventInvalidations({
    queryClient: client,
    event: { topic: 'jobs', action: 'capture_progress', id: 'job-42' },
  });
  assert.equal(hasKey(invalidated, studioQueryKeys.demos.detail('job-42')), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.storage.all), false);
  assert.equal(hasKey(invalidated, studioQueryKeys.autopilot.matches), false);

  invalidated.length = 0;
  await applyStudioEventInvalidations({
    queryClient: client,
    event: { topic: 'videos', action: 'ready', id: 'job-42' },
  });
  assert.equal(hasKey(invalidated, studioQueryKeys.videos.all), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.storage.all), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.demos.detail('job-42')), true);

  invalidated.length = 0;
  await applyStudioEventInvalidations({
    queryClient: client,
    event: { topic: 'streams', action: 'rendered', id: 'stream-9' },
  });
  assert.equal(hasKey(invalidated, studioQueryKeys.streams.detail('stream-9')), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.videos.all), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.storage.all), true);

  invalidated.length = 0;
  await applyStudioEventInvalidations({
    queryClient: client,
    event: { topic: 'library', action: 'analysis_saved' },
  });
  assert.equal(hasKey(invalidated, studioQueryKeys.library.all), true);

  invalidated.length = 0;
  await applyStudioEventInvalidations({
    queryClient: client,
    event: { topic: 'autopilot', action: 'settings' },
  });
  assert.equal(hasKey(invalidated, studioQueryKeys.autopilot.all), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.settings.autopilot), true);
});

test('connectStudioEvents skips web edition and tracks live connection, invalidations, and reconnect in desktop', async () => {
  const client = createStudioQueryClient();
  const invalidated = recordInvalidations(client);
  const sources: FakeEventSource[] = [];

  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  const webDisconnect = connectStudioEvents({
    queryClient: client,
    createEventSource: (url) => {
      const src = new FakeEventSource(url);
      sources.push(src);
      return src;
    },
  });
  assert.equal(sources.length, 0);
  assert.equal(getSseConnectedSnapshot(), false);
  webDisconnect();

  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  const disconnect = connectStudioEvents({
    queryClient: client,
    reconnectDelaysMs: [10],
    createEventSource: (url) => {
      const src = new FakeEventSource(url);
      sources.push(src);
      return src;
    },
  });

  assert.equal(sources.length, 1);
  assert.equal(sources[0]?.url, STUDIO_EVENTS_PATH);
  assert.equal(getSseConnectedSnapshot(), false);

  sources[0]?.emit('connected', JSON.stringify({ topic: 'connected' }));
  assert.equal(getSseConnectedSnapshot(), true);
  assert.equal(invalidated.length, 0);

  sources[0]?.emit('autopilot', JSON.stringify({ topic: 'autopilot', action: 'discovered' }));
  assert.equal(hasKey(invalidated, studioQueryKeys.autopilot.all), true);

  invalidated.length = 0;
  sources[0]?.emitError(2);
  assert.equal(getSseConnectedSnapshot(), false);
  assert.equal(sources[0]?.closed, true);

  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(sources.length, 2);

  sources[1]?.emit('connected', JSON.stringify({ topic: 'connected' }));
  assert.equal(getSseConnectedSnapshot(), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.activity), true);
  assert.equal(hasKey(invalidated, studioQueryKeys.autopilot.all), true);

  disconnect();
  assert.equal(getSseConnectedSnapshot(), false);
  assert.equal(sources[1]?.closed, true);
});
