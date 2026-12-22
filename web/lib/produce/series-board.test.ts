import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Match } from '../api/types.ts';
import { seriesBoardDemos, seriesPov } from './series-board.ts';

test('a failed map added again shows once, as the new demo', () => {
  const demos = seriesBoardDemos([
    { jobId: 'a', fileName: 'm1-mirage.dem', status: 'failed' },
    { jobId: 'b', fileName: 'm2-nuke.dem', status: 'failed' },
    { jobId: 'c', fileName: 'm1-mirage.dem', status: 'scanned' },
  ]);
  assert.deepEqual(demos.map((demo) => [demo.jobId, demo.state]), [['c', 'unpicked'], ['b', 'failed']]);
});

test('the series player is the one most maps were analysed for', () => {
  const match = (id: string, steamId: string, player: string, seriesId = 's'): Match => ({
    id, map: 'Mirage', score: '', playedAt: '', decentPlays: 0, seriesId, targetSteamId: steamId, player,
    stats: { kills: 0, deaths: 0, assists: 0, mvps: 0, kd: 0 },
  });
  const matches = [match('1', 'x', 'bruma'), match('2', 'y', 'kiro'), match('3', 'y', 'kiro'), match('4', 'x', 'bruma', 'other'), match('5', 'x', 'bruma', 'other')];
  assert.deepEqual(seriesPov(matches, 's'), { steamId: 'y', name: 'kiro' });
});
