import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_UPDATE_STATE,
  appUpdateAction,
  appUpdateCheckOutcome,
  appUpdateLabel,
  appUpdateNotice,
  appUpdatePercent,
  appUpdateTitle,
  appUpdateVisible,
  parseAppUpdateStatus,
} from './app-update.ts';

test('parses desktop update snapshots and rejects extras', () => {
  const cases: Array<{ name: string; value: unknown; ok: boolean }> = [
    { name: 'idle', value: { state: 'idle' }, ok: true },
    { name: 'available', value: { state: 'available', version: '2.4.29', currentVersion: '2.4.28' }, ok: true },
    { name: 'downloading', value: { state: 'downloading', version: '2.4.29', received: 10, total: 100 }, ok: true },
    { name: 'ready', value: { state: 'ready', version: '2.4.29' }, ok: true },
    { name: 'error', value: { state: 'error', message: 'No se ha podido consultar GitHub Releases.' }, ok: true },
    { name: 'unknown state', value: { state: 'restart' }, ok: false },
    { name: 'extra key', value: { state: 'idle', extra: true }, ok: false },
    { name: 'bad version', value: { state: 'ready', version: 'v2.4.29' }, ok: false },
    { name: 'ipc error wrapper', value: { ok: false, error: 'nope' }, ok: false },
  ];
  for (const row of cases) {
    const parsed = parseAppUpdateStatus(row.value);
    assert.equal(parsed !== null, row.ok, row.name);
  }
});

test('hides current builds and labels the actionable states', () => {
  assert.equal(appUpdateVisible({ state: APP_UPDATE_STATE.idle }), false);
  assert.equal(appUpdateVisible({ state: APP_UPDATE_STATE.current, version: '2.4.28' }), false);
  assert.equal(appUpdateVisible({ state: APP_UPDATE_STATE.unavailable }), false);
  assert.equal(appUpdateVisible({ state: APP_UPDATE_STATE.available, version: '2.4.29', currentVersion: '2.4.28' }), true);

  assert.equal(
    appUpdateLabel({ state: APP_UPDATE_STATE.available, version: '2.4.29', currentVersion: '2.4.28' }),
    'Actualizar',
  );
  assert.equal(appUpdateLabel({ state: APP_UPDATE_STATE.ready, version: '2.4.29' }), 'Actualizar');
  assert.match(appUpdateTitle({ state: APP_UPDATE_STATE.ready, version: '2.4.29' }, false), /^Actualizar a 2.4.29/);
  assert.equal(
    appUpdateLabel({ state: APP_UPDATE_STATE.downloading, version: '2.4.29', received: 41, total: 100 }),
    '41 %',
  );
  assert.equal(
    appUpdatePercent({ state: APP_UPDATE_STATE.downloading, version: '2.4.29', received: 10, total: null }),
    undefined,
  );
  assert.equal(appUpdateAction({ state: APP_UPDATE_STATE.error, message: 'falló' }), 'check');
  assert.equal(
    appUpdateAction({ state: APP_UPDATE_STATE.available, version: '2.4.29', currentVersion: '2.4.28' }),
    'install',
  );
  assert.equal(
    appUpdateTitle({ state: APP_UPDATE_STATE.ready, version: '2.4.29' }, true),
    'Espera a que terminen captura y edición para instalar',
  );
});

test('Buscar actualizaciones names every outcome in words, the error with its cause', () => {
  assert.deepEqual(appUpdateCheckOutcome({ state: APP_UPDATE_STATE.checking }), { tone: 'progress', text: 'Comprobando…' });
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.current, version: '5.37.0' }),
    { tone: 'success', text: 'Tienes la última versión (5.37.0).' },
  );
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.available, version: '5.38.0', currentVersion: '5.37.0' }),
    { tone: 'info', text: 'Hay una versión nueva: 5.38.0. Tienes la 5.37.0. Pulsa Actualizar para descargarla.' },
  );
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.downloading, version: '5.38.0', received: 25, total: 100 }),
    { tone: 'progress', text: 'Descargando 5.38.0 (25 %).' },
  );
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.ready, version: '5.38.0' }),
    { tone: 'info', text: 'La versión 5.38.0 está descargada y verificada. Pulsa Actualizar para instalarla.' },
  );
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.installing, version: '5.38.0' }),
    { tone: 'progress', text: 'Instalando 5.38.0. Studio se cierra y se vuelve a abrir.' },
  );
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.error, message: 'No se ha podido consultar GitHub Releases. Causa: HTTP 503' }),
    { tone: 'error', text: 'No se ha podido consultar GitHub Releases. Causa: HTTP 503' },
  );
  assert.equal(appUpdateCheckOutcome({ state: APP_UPDATE_STATE.idle }), null);
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.unavailable }),
    { tone: 'info', text: 'Las actualizaciones solo funcionan en Studio instalado.' },
  );
  assert.deepEqual(parseAppUpdateStatus({ state: APP_UPDATE_STATE.store }), { state: APP_UPDATE_STATE.store });
  assert.equal(appUpdateVisible({ state: APP_UPDATE_STATE.store }), false);
  assert.deepEqual(
    appUpdateCheckOutcome({ state: APP_UPDATE_STATE.store }),
    { tone: 'info', text: 'Microsoft Store actualiza Studio por ti.' },
  );
});

test('an error that names stray Studio processes offers to close them and update', () => {
  const value = { state: 'error', message: 'Siguen abiertos procesos de Studio sin trabajo: zv-editor.exe (PID 4120).', action: 'close-workers' };
  const parsed = parseAppUpdateStatus(value);
  assert.deepEqual(parsed, value);
  if (parsed === null) return;
  assert.equal(appUpdateLabel(parsed), 'Cerrar procesos y actualizar');
  assert.equal(appUpdateAction(parsed), 'install');
  assert.equal(appUpdateTitle(parsed, false), value.message);
  assert.equal(parseAppUpdateStatus({ ...value, action: 'kill-everything' }), null);
});

test('an unfinished install shows its notice with a link to the release', () => {
  const value = {
    state: 'error',
    message: 'La actualización a 2.4.29 no se completó. Revisa C:/studio.log o descarga el instalador.',
    link: 'https://github.com/rechedev9/cliphub/releases/tag/v2.4.29',
  };
  const parsed = parseAppUpdateStatus(value);
  assert.deepEqual(parsed, value);
  if (parsed === null) return;
  assert.deepEqual(appUpdateNotice(parsed), { text: value.message, link: value.link });
  assert.equal(appUpdateNotice({ state: APP_UPDATE_STATE.error, message: 'falló' }), null);
  assert.equal(parseAppUpdateStatus({ ...value, link: 'https://evil.example/cliphub.exe' }), null);
  assert.equal(parseAppUpdateStatus({ ...value, link: 'https://github.com/rechedev9/cliphub/releases/tag/v2.4.29/../../x' }), null);
});
