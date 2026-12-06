import { QueryClient } from '@tanstack/react-query';
import { normalizeApiError } from './api-error.ts';

export const STUDIO_QUERY_STALE_TIME_MS = 10_000;
export const STUDIO_QUERY_GC_TIME_MS = 5 * 60 * 1000;
export const STUDIO_MUTATION_GC_TIME_MS = 60_000;
export const STUDIO_MAX_RETRIES = 2;

export function shouldRetryStudioQuery(failureCount: number, error: unknown): boolean {
  const normalized = normalizeApiError(error);
  if (!normalized.retryable) return false;
  const maxRetries = normalized.offline ? 1 : STUDIO_MAX_RETRIES;
  return failureCount < maxRetries;
}

export function studioRetryDelay(attemptIndex: number): number {
  return Math.min(1000 * 2 ** attemptIndex, 4000);
}

export interface StudioQueryClientOptions {
  readonly staleTimeMs?: number;
  readonly gcTimeMs?: number;
}

export function createStudioQueryClient(options: StudioQueryClientOptions = {}): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: options.staleTimeMs ?? STUDIO_QUERY_STALE_TIME_MS,
        gcTime: options.gcTimeMs ?? STUDIO_QUERY_GC_TIME_MS,
        retry: shouldRetryStudioQuery,
        retryDelay: studioRetryDelay,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: false,
        gcTime: STUDIO_MUTATION_GC_TIME_MS,
      },
    },
  });
}

let sharedClient: QueryClient | undefined;

export function getSharedStudioQueryClient(): QueryClient {
  if (typeof window === 'undefined') {
    return createStudioQueryClient();
  }
  sharedClient ??= createStudioQueryClient();
  return sharedClient;
}
