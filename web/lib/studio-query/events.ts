import { useSyncExternalStore } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { assertEditionServes } from '../api/edition-fetch.ts';
import { currentEdition } from '../edition-routes.ts';
import { studioQueryKeys } from './query-keys.ts';

export const STUDIO_EVENTS_PATH = '/api/events' as const;

export const STUDIO_EVENT_TOPICS = [
  'connected',
  'jobs',
  'videos',
  'streams',
  'library',
  'autopilot',
] as const;

export type StudioEventTopic = (typeof STUDIO_EVENT_TOPICS)[number];

export type StudioEventPayload = {
  readonly topic: StudioEventTopic;
  readonly action?: string;
  readonly id?: string;
  readonly timestamp?: string;
};

export type EventSourceLike = {
  readonly readyState: number;
  addEventListener: (type: string, listener: (event: MessageEvent<string>) => void) => void;
  removeEventListener?: (type: string, listener: (event: MessageEvent<string>) => void) => void;
  onopen?: ((event: Event) => void) | null;
  onerror?: ((event: Event) => void) | null;
  onmessage?: ((event: MessageEvent<string>) => void) | null;
  close: () => void;
};

const EVENT_SOURCE_CLOSED_STATE = 2;
const RECONNECT_DELAYS_MS = [2000, 5000, 10_000, 30_000] as const;

let sseConnected = false;
const sseListeners = new Set<() => void>();

export function getSseConnectedSnapshot(): boolean {
  return sseConnected;
}

export function getSseServerSnapshot(): boolean {
  return false;
}

export function subscribeSseConnected(listener: () => void): () => void {
  sseListeners.add(listener);
  return () => {
    sseListeners.delete(listener);
  };
}

export function setSseConnected(next: boolean): void {
  if (sseConnected === next) return;
  sseConnected = next;
  for (const listener of sseListeners) listener();
}

export function useSseConnected(): boolean {
  return useSyncExternalStore(
    subscribeSseConnected,
    getSseConnectedSnapshot,
    getSseServerSnapshot,
  );
}

function isStudioEventTopic(value: unknown): value is StudioEventTopic {
  return (
    value === 'connected' ||
    value === 'jobs' ||
    value === 'videos' ||
    value === 'streams' ||
    value === 'library' ||
    value === 'autopilot'
  );
}

export function parseStudioEventPayload(
  raw: unknown,
  fallbackTopic?: StudioEventTopic,
): StudioEventPayload | null {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return fallbackTopic === undefined ? null : { topic: fallbackTopic };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fallbackTopic === undefined ? null : { topic: fallbackTopic };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return fallbackTopic === undefined ? null : { topic: fallbackTopic };
  }
  const topicValue = Reflect.get(parsed, 'topic');
  const topic = isStudioEventTopic(topicValue) ? topicValue : fallbackTopic;
  if (topic === undefined) return null;
  const actionValue = Reflect.get(parsed, 'action');
  const idValue = Reflect.get(parsed, 'id');
  const timestampValue = Reflect.get(parsed, 'timestamp');
  return {
    topic,
    action: typeof actionValue === 'string' && actionValue !== '' ? actionValue : undefined,
    id: typeof idValue === 'string' && idValue !== '' ? idValue : undefined,
    timestamp: typeof timestampValue === 'string' && timestampValue !== '' ? timestampValue : undefined,
  };
}

export async function invalidateQueriesAfterReconnect(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.shellActivity }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.all }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.all }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.library.all }),
    queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.all }),
  ]);
}

export async function applyStudioEventInvalidations({
  queryClient,
  event,
}: {
  readonly queryClient: QueryClient;
  readonly event: StudioEventPayload;
}): Promise<void> {
  const tasks: Array<Promise<void>> = [];

  switch (event.topic) {
    case 'connected':
      return;
    case 'jobs': {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }));
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.shellActivity }));
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.list }));
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.jobs.all }));
      if (event.id !== undefined) {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(event.id) }));
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.status.job(event.id) }));
      }
      if (event.action !== 'capture_progress') {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.planReady }));
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }));
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.matches }));
        if (event.id !== undefined) {
          tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.tactical.status(event.id) }));
          tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.tactical.analysis(event.id) }));
          tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.clips(event.id) }));
          tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.recapClips(event.id) }));
          tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.deathClips(event.id) }));
          tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.proposedShorts(event.id) }));
        }
      }
      break;
    }
    case 'videos': {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }));
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.shellActivity }));
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }));
      if (event.id !== undefined) {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.demos.detail(event.id) }));
      }
      if (event.action !== 'render_progress') {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }));
        if (event.id !== undefined) {
          tasks.push(
            queryClient.invalidateQueries({
              queryKey: ['demos', 'detail', event.id, 'versions'],
            }),
          );
        }
      }
      break;
    }
    case 'streams': {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.activity }));
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.shellActivity }));
      if (event.id !== undefined) {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.list }));
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.detail(event.id) }));
      } else {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.streams.all }));
      }
      if (
        event.action === 'rendered' ||
        event.action === 'render_rendered' ||
        event.action === 'deleted' ||
        event.action === 'video_deleted' ||
        event.action === 'render_deleted'
      ) {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.videos.all }));
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.storage.all }));
      }
      break;
    }
    case 'library': {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.library.all }));
      break;
    }
    case 'autopilot': {
      tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.autopilot.all }));
      if (event.action === 'settings') {
        tasks.push(queryClient.invalidateQueries({ queryKey: studioQueryKeys.settings.autopilot }));
      }
      break;
    }
  }

  await Promise.all(tasks);
}

export type ConnectStudioEventsOptions = {
  readonly queryClient: QueryClient;
  readonly createEventSource?: (url: string) => EventSourceLike;
  readonly reconnectDelaysMs?: readonly number[];
};

export function connectStudioEvents(options: ConnectStudioEventsOptions): () => void {
  if (currentEdition() !== 'desktop') {
    setSseConnected(false);
    return () => undefined;
  }

  const create =
    options.createEventSource ??
    (typeof EventSource !== 'undefined'
      ? (url: string): EventSourceLike => new EventSource(url)
      : undefined);

  if (create === undefined) {
    setSseConnected(false);
    return () => undefined;
  }

  assertEditionServes(STUDIO_EVENTS_PATH);

  const delays = options.reconnectDelaysMs ?? RECONNECT_DELAYS_MS;
  let disposed = false;
  let current: EventSourceLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let hasOpenedOnce = false;
  let lostConnection = false;
  let retryAttempt = 0;

  const clearReconnectTimer = (): void => {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
  };

  const handleTopicEvent = (topic: StudioEventTopic) => (message: MessageEvent<string>): void => {
    if (disposed) return;
    if (topic === 'connected') {
      retryAttempt = 0;
      const shouldRefresh = lostConnection && hasOpenedOnce;
      hasOpenedOnce = true;
      lostConnection = false;
      setSseConnected(true);
      if (shouldRefresh) {
        void invalidateQueriesAfterReconnect(options.queryClient);
      }
      return;
    }
    const payload = parseStudioEventPayload(message.data, topic);
    if (payload !== null) {
      void applyStudioEventInvalidations({ queryClient: options.queryClient, event: payload });
    }
  };

  const openStream = (): void => {
    if (disposed) return;
    clearReconnectTimer();
    const es = create(STUDIO_EVENTS_PATH);
    current = es;

    const markOpen = (): void => {
      if (disposed || current !== es) return;
      retryAttempt = 0;
      const shouldRefresh = lostConnection && hasOpenedOnce;
      hasOpenedOnce = true;
      lostConnection = false;
      setSseConnected(true);
      if (shouldRefresh) {
        void invalidateQueriesAfterReconnect(options.queryClient);
      }
    };

    es.onopen = () => {
      markOpen();
    };

    for (const topic of STUDIO_EVENT_TOPICS) {
      es.addEventListener(topic, handleTopicEvent(topic));
    }

    es.onmessage = (message: MessageEvent<string>) => {
      if (disposed || current !== es) return;
      const payload = parseStudioEventPayload(message.data);
      if (payload === null) return;
      if (payload.topic === 'connected') {
        markOpen();
        return;
      }
      void applyStudioEventInvalidations({ queryClient: options.queryClient, event: payload });
    };

    es.onerror = () => {
      if (disposed || current !== es) return;
      if (hasOpenedOnce) lostConnection = true;
      setSseConnected(false);
      if (es.readyState === EVENT_SOURCE_CLOSED_STATE) {
        es.close();
        current = null;
        const delay = delays[Math.min(retryAttempt, delays.length - 1)] ?? 5000;
        retryAttempt += 1;
        reconnectTimer = setTimeout(() => {
          openStream();
        }, delay);
      }
    };
  };

  openStream();

  return () => {
    disposed = true;
    clearReconnectTimer();
    if (current !== null) {
      current.close();
      current = null;
    }
    setSseConnected(false);
  };
}
