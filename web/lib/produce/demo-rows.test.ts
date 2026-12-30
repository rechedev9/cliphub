import test from 'node:test';
import assert from 'node:assert/strict';
import type { Match, Video } from '../api/types.ts';
import { HUB_ROW_STAGE, toOutput, type HubMatch, type HubRowStage } from '../clips/hub.ts';
import { demoDeleteDescription, demoDeleteTitle, oneRowPerDemo } from './demo-rows.ts';

function row(id: string, stage: HubRowStage, demoSha256?: string, shortAt?: number): HubMatch {
  const match: Match = {
    id, map: 'Mirage', score: '', playedAt: '2026-10-30T20:00:00Z', stats: { kills: 0, deaths: 0, assists: 0, mvps: 0, kd: 0 },
    decentPlays: 0, ...(demoSha256 === undefined ? {} : { demoSha256 }),
  };
  const video: Video = { id: `v-${id}`, jobId: id, title: id, map: 'de_mirage', score: '', mode: 'clean', status: 'ready', createdAt: shortAt ?? 0 };
  return { match, stage, shorts: shortAt === undefined ? [] : [toOutput(video)], fulls: [] };
}

test('jobs of the same demo fold into one row that opens the newest ready job', () => {
  // 5kMirage after a Short and two Grabar POV jobs from Analizar, newest first.
  const rows = [
    row('pov-2', HUB_ROW_STAGE.parsing, 'sha-mirage'),
    row('pov-1', HUB_ROW_STAGE.ready, 'sha-mirage'),
    row('anubis', HUB_ROW_STAGE.ready, 'sha-anubis'),
    row('short', HUB_ROW_STAGE.ready, 'sha-mirage', 5),
  ];
  const groups = oneRowPerDemo(rows);
  assert.deepEqual(groups.map((group) => [group.match.id, group.jobIds, group.shorts.map((output) => output.id)]), [
    ['pov-1', ['pov-2', 'pov-1', 'short'], ['v-short']],
    ['anubis', ['anubis'], []],
  ]);
});

test('a demo with no ready job shows its newest job, and jobs without a checksum stay apart', () => {
  const groups = oneRowPerDemo([row('b', HUB_ROW_STAGE.failed, 'sha'), row('a', HUB_ROW_STAGE.parsing, 'sha'), row('x', HUB_ROW_STAGE.ready), row('y', HUB_ROW_STAGE.ready)]);
  assert.deepEqual(groups.map((group) => group.match.id), ['b', 'x', 'y']);
});

test('the delete dialog names the map without internal flow words', () => {
  assert.equal(demoDeleteTitle('Cache'), '¿Borrar la demo de Cache?');
});

test('the delete dialog counts the videos of every job of the demo and keeps the partida in Partidas', () => {
  const [mirage, anubis] = oneRowPerDemo([row('pov', HUB_ROW_STAGE.ready, 'sha-mirage', 2), row('short', HUB_ROW_STAGE.ready, 'sha-mirage', 1), row('anubis', HUB_ROW_STAGE.ready, 'sha-anubis')]);
  assert.ok(mirage !== undefined && anubis !== undefined);
  assert.equal(
    demoDeleteDescription(mirage),
    'Se borran esta copia de la demo, sus 2 vídeos y sus capturas. Si la partida está en Partidas, sigue ahí. No se puede deshacer.',
  );
  assert.equal(
    demoDeleteDescription(anubis),
    'Se borran esta copia de la demo y sus capturas. Si la partida está en Partidas, sigue ahí. No se puede deshacer.',
  );
  const [one] = oneRowPerDemo([row('short', HUB_ROW_STAGE.ready, 'sha-cache', 1)]);
  assert.ok(one !== undefined);
  assert.equal(
    demoDeleteDescription(one),
    'Se borran esta copia de la demo, su vídeo y sus capturas. Si la partida está en Partidas, sigue ahí. No se puede deshacer.',
  );
});
