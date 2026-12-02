import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isFullDemoSnapshot, type FullDemoCameraCandidate } from '../full-demo-plan.ts';
import {
  cameraCandidateDetails, cameraEmptyReason, cameraIdRound, cameraOmittedText,
  effectiveCameraSelection, isAutoCameraSelection, visibleCameraCandidates,
} from './full-demo-camera.ts';
import { cameraSummaryText, fullDemoBriefItems } from './full-demo-brief.ts';
import { fullDemoWarningText } from './full-demo-notices.ts';

function planDocument() {
  const value: unknown = JSON.parse(readFileSync(new URL('../full-demo-plan.fixture.json', import.meta.url), 'utf8'));
  assert.ok(isFullDemoSnapshot(value));
  return value.document;
}

function candidate(round: number, score: number, extra: Partial<FullDemoCameraCandidate> = {}): FullDemoCameraCandidate {
  const tick = round * 1000;
  return {
    id: `round-${String(round).padStart(3, '0')}-camera-${tick}`,
    round_id: `round-${String(round).padStart(3, '0')}`,
    round,
    kill_tick: tick,
    start_tick: tick - 320,
    end_tick: tick + 64,
    round_seconds: 48,
    enemy_steamid64: '76561198000000001',
    enemy_name: `Rival ${round}`,
    score,
    rank: 1,
    move_units: 12,
    ...extra,
  };
}

test('candidates format weapon, headshot, multikill and highlights in Spanish', () => {
  assert.deepEqual(cameraCandidateDetails({ weapon: 'ak47', headshot: true, round_kills: 3, highlights: ['clutch_won:1v2', 'entry', 'through_smoke'] }), [
    'AK-47', 'HS', '3K en la ronda', 'Clutch 1v2 ganado', 'Entry', 'A través de humo',
  ]);
  assert.deepEqual(cameraCandidateDetails({ weapon: 'awp', round_kills: 5, highlights: ['noscope'] }), [
    'AWP', 'ACE en la ronda', 'No-scope',
  ]);
  assert.deepEqual(cameraCandidateDetails({ round_kills: 1 }), []);
});

test('visible candidates filter by rounds, rank by score and display in chronological order', () => {
  const all = [
    candidate(9, 1.2, { enemy_name: '' }),
    candidate(2, 3.5),
    candidate(5, 2.1),
  ];
  const visible = visibleCameraCandidates(all, [2, 9]);
  assert.deepEqual(visible.map((entry) => [entry.round, entry.enemy, entry.time, entry.effectiveRank, entry.recommended]), [
    [2, 'Rival 2', '0:48', 1, true],
    [9, 'Rival', '0:48', 2, true],
  ]);
});

test('effective selection handles automatic, removed and explicit moment choices', () => {
  const visible = visibleCameraCandidates([
    candidate(1, 1.0),
    candidate(2, 5.0),
    candidate(3, 4.0),
    candidate(4, 3.0),
    candidate(5, 2.0),
    candidate(6, 0.5),
  ], undefined);

  const auto = effectiveCameraSelection(visible, { enabled: true, max_windows: 2 });
  assert.deepEqual([...auto].sort(), ['round-002-camera-2000', 'round-003-camera-3000']);
  assert.equal(isAutoCameraSelection({ choices: visible, selected: auto, max: 2 }), true);

  const withRemoved = effectiveCameraSelection(visible, { enabled: true, max_windows: 2, removed: ['round-003-camera-3000'] });
  assert.deepEqual([...withRemoved], ['round-002-camera-2000']);
  assert.equal(isAutoCameraSelection({ choices: visible, selected: withRemoved, max: 2 }), false);

  const explicit = effectiveCameraSelection(visible, { enabled: true, max_windows: 2, selected: ['round-001-camera-1000', 'round-006-camera-6000'] });
  assert.deepEqual([...explicit].sort(), ['round-001-camera-1000', 'round-006-camera-6000']);
  assert.equal(isAutoCameraSelection({ choices: visible, selected: explicit, max: 5 }), false);
});

test('notices, omissions and summary reflect the real moment count', () => {
  assert.match(fullDemoWarningText({ code: 'second_camera_skipped', message: '' }), /sale sin ella/);
  assert.match(fullDemoWarningText({ code: 'second_camera_unavailable', message: '' }), /movimientos de los enemigos/);
  assert.match(fullDemoWarningText({ code: 'second_camera_omitted', message: '', round_id: 'round-012' }), /sale sin ella\. Ronda 12\./);
  assert.equal(cameraIdRound('round-012-camera-81234'), 12);
  assert.equal(cameraIdRound('nope'), null);
  assert.match(cameraOmittedText('round-012-camera-81234'), /de la ronda 12 no se pudo grabar/);
  assert.doesNotMatch(cameraOmittedText('round-012-camera-81234'), /[–—]/);
  assert.match(cameraEmptyReason({ ...planDocument(), warnings: [{ code: 'second_camera_skipped', message: '' }] }), /Ninguna baja/);
  assert.match(cameraEmptyReason(null), /aguantar el ángulo 5 s/);

  assert.equal(cameraSummaryText({ enabled: false }), 'No');
  assert.equal(cameraSummaryText({ enabled: true, loading: true }), 'Buscando…');
  assert.equal(cameraSummaryText({ enabled: true, status: 'unavailable' }), 'No disponible');
  assert.equal(cameraSummaryText({ enabled: true, status: 'ready', total: 0, selectedCount: 0 }), 'Sin momentos válidos');
  assert.equal(cameraSummaryText({ enabled: true, status: 'ready', total: 4, selectedCount: 0 }), 'Ninguno');
  assert.equal(cameraSummaryText({ enabled: true, status: 'ready', total: 4, selectedCount: 1 }), '1 momento');
  assert.equal(cameraSummaryText({ enabled: true, status: 'ready', total: 4, selectedCount: 3 }), '3 momentos');

  const options = planDocument().options;
  const row = (on: boolean, skipped: boolean, cameraSummary?: { status: 'ready' | 'needs_scan' | 'unavailable' | null; loading: boolean; total: number; selectedCount: number }) =>
    fullDemoBriefItems({
      options: on ? { ...options, second_camera: { enabled: true, max_windows: 5 } } : options,
      voiceAvailability: null,
      cameraSkipped: skipped,
      cameraSummary,
    }).find((item) => item.label === 'Segunda cámara')?.value;
  assert.equal(row(false, false), 'No');
  assert.equal(row(true, false), 'Sí, hasta 5');
  assert.equal(row(true, true), 'Omitida');
  assert.equal(row(true, false, { status: 'ready', loading: false, total: 8, selectedCount: 3 }), '3 momentos');
});
