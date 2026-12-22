import test from 'node:test';
import assert from 'node:assert/strict';
import { LibraryApiError } from './api/library.ts';
import { SERVICE_UNAVAILABLE_CODE } from './api/types.ts';
import { LIST_UNREAD, contentView, listReadFailed, listReadRetried, type ListRead } from './list-read.ts';

const serverError = new LibraryApiError('library request failed (500)', 500);
const stopped = new LibraryApiError('analysis service unavailable', 503, SERVICE_UNAVAILABLE_CODE);

test('a failed first read has a failure and no rows to mistake for an empty library', () => {
  assert.deepEqual(listReadFailed(LIST_UNREAD, serverError), { items: null, failure: 'error' });
  assert.deepEqual(listReadFailed(LIST_UNREAD, stopped), { items: null, failure: 'offline' });
});

test('a list endpoint that answers 404 is a failure, not a deleted record', () => {
  assert.equal(listReadFailed(LIST_UNREAD, new LibraryApiError('not found', 404)).failure, 'error');
});

test('a failed refresh keeps the rows on screen but not an empty answer', () => {
  const rows: ListRead<string> = { items: ['a'], failure: null };
  const none: ListRead<string> = { items: [], failure: null };
  assert.equal(listReadFailed(rows, serverError), rows);
  assert.deepEqual(listReadFailed(none, serverError), { items: null, failure: 'error' });
});

test('a retry goes back to loading and leaves rows alone', () => {
  const rows: ListRead<string> = { items: ['a'], failure: null };
  assert.deepEqual(listReadRetried<string>({ items: null, failure: 'offline' }), LIST_UNREAD);
  assert.equal(listReadRetried(rows), rows);
});

test('the empty view needs a complete read without failures', () => {
  assert.equal(contentView({ shown: false, loaded: true, failed: false }), 'empty');
  assert.equal(contentView({ shown: false, loaded: true, failed: true }), 'failed');
  assert.equal(contentView({ shown: false, loaded: false, failed: true }), 'failed');
  assert.equal(contentView({ shown: false, loaded: false, failed: false }), 'loading');
  assert.equal(contentView({ shown: true, loaded: false, failed: true }), 'content');
});
