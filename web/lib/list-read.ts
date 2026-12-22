import { loadErrorKind } from './load-error.ts';

export type ListFailure = 'offline' | 'error';
export type ListRead<T> = { readonly items: T[] | null; readonly failure: ListFailure | null };
export type ContentView = 'content' | 'loading' | 'failed' | 'empty';

export const LIST_UNREAD: ListRead<never> = { items: null, failure: null };

export function listFailure(error: unknown): ListFailure {
  return loadErrorKind(error) === 'offline' ? 'offline' : 'error';
}

export function hasRows(items: readonly unknown[] | null): boolean {
  return items !== null && items.length > 0;
}

export function listReadFailed<T>(current: ListRead<T>, error: unknown): ListRead<T> {
  return hasRows(current.items) ? current : { items: null, failure: listFailure(error) };
}

export function listReadRetried<T>(current: ListRead<T>): ListRead<T> {
  return current.failure === null ? current : LIST_UNREAD;
}

export function contentView(read: { shown: boolean; loaded: boolean; failed: boolean }): ContentView {
  if (read.shown) return 'content';
  if (read.failed) return 'failed';
  return read.loaded ? 'empty' : 'loading';
}
