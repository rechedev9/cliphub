import test from 'node:test';
import assert from 'node:assert/strict';
import { awaitsFirstSearch, findingHeading, findingView, searchInProgress, tapeMarks } from './finding.ts';
import type { StreamPlay } from '../api/streams.ts';

const download = (percent: number | undefined) => ({ downloaded_bytes: 10, total_bytes: 20, percent });

test('download and search fill one bar that never restarts for a long video', () => {
  assert.equal(findingView({ kind: 'download', search: true, download: download(80) }).percent, 40);
  assert.equal(findingView({ kind: 'download', search: true, download: download(100) }).percent, 50);
  assert.equal(findingView({ kind: 'search', downloaded: true, progress: 0 }).percent, 50);
  assert.equal(findingView({ kind: 'search', downloaded: true, progress: 1 }).percent, 100);
});

test('a clip download and a local file search use the whole bar', () => {
  assert.equal(findingView({ kind: 'download', search: false, download: download(80) }).percent, 80);
  assert.equal(findingView({ kind: 'search', downloaded: false, progress: 0.25 }).percent, 25);
});

test('an unknown download length shows no number', () => {
  assert.equal(findingView({ kind: 'download', search: true, download: download(undefined) }).percent, undefined);
  assert.equal(findingView({ kind: 'download', search: true, download: undefined }).percent, undefined);
});

test('the heading names the download until the search begins', () => {
  assert.equal(findingHeading(true), 'Trayendo el vídeo');
  assert.equal(findingHeading(false), 'Buscando tus jugadas');
});

test('the tape places each jugada at its first kill', () => {
  const play: StreamPlay = { id: 'play-001', label: 'ACE', start_seconds: 20, end_seconds: 40, kill_seconds: [25], score: 100 };
  assert.deepEqual(tapeMarks([play], 100), [{ id: 'play-001', label: 'ACE', leftPercent: 25 }]);
  assert.deepEqual(tapeMarks([play], 0), []);
});

test('only a new long video waits for its search', () => {
  assert.equal(awaitsFirstSearch({ source_kind: 'vod' }, 0), true);
  assert.equal(awaitsFirstSearch({ source_kind: 'vod' }, 1), false);
  assert.equal(awaitsFirstSearch({ source_kind: 'clip' }, 0), false);
  assert.equal(searchInProgress({ status: 'running', progress: 0.2, plays: [] }), true);
  assert.equal(searchInProgress({ status: 'done', progress: 1, plays: [] }), false);
});
