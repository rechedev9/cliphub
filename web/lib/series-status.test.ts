import test from 'node:test';
import assert from 'node:assert/strict';
import type { VideoStatus } from './api/types.ts';
import { isSeriesId, seriesReelIsActive, seriesReelLabel, seriesTitle } from './series-status.ts';

test('seriesTitle reads singular for one map and plural otherwise', () => {
  assert.equal(seriesTitle(1), 'Serie de 1 mapa');
  assert.equal(seriesTitle(2), 'Serie de 2 mapas');
  assert.equal(seriesTitle(5), 'Serie de 5 mapas');
});

test('isSeriesId accepts client-minted UUIDs and rejects other route values', () => {
  assert.equal(isSeriesId('4c6192d1-0bfa-4713-aa69-0d094641d8aa'), true);
  assert.equal(isSeriesId('4C6192D1-0BFA-4713-AA69-0D094641D8AA'), true);
  for (const bad of ['', 'serie-1', '4c6192d1', '4c6192d1-0bfa-4713-aa69-0d094641d8aa-extra']) {
    assert.equal(isSeriesId(bad), false, bad);
  }
});

test('labels every reel status and keeps polling only while it moves', () => {
  const cases: Array<[VideoStatus, string, boolean]> = [
    ['queued', 'vídeo en cola', true],
    ['recording', 'grabando vídeo', true],
    ['composing', 'montando vídeo', true],
    ['ready', 'vídeo listo', false],
    ['failed', 'vídeo fallido', false],
  ];
  for (const [status, label, active] of cases) {
    assert.equal(seriesReelLabel(status), label, status);
    assert.equal(seriesReelIsActive(status), active, status);
  }
});
