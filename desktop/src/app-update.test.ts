import assert from 'node:assert/strict';
import type { SpawnOptions } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  APP_UPDATE_STATE,
  AppUpdateController,
  checksumForFile,
  compareVersions,
  digestMatches,
  installerAssetName,
  parseGithubLatestRelease,
  parseReleaseVersion,
  releaseDownloadUrl,
  spawnVerifiedInstaller,
  type AppUpdateHost,
  type AppUpdateStatus,
  type UpdateFailurePhase,
  updateFeedBase,
} from './app-update.ts';
import type { StrayWorker } from './studio-jobs.ts';
import { WORK_UNREADABLE, type RunningWork } from './studio-work.ts';

test('parses and compares release versions', () => {
  const cases: Array<[string, string, string]> = [
    ['v2.4.29', '2.4.29', 'strips the leading v'],
    ['2.4.29', '2.4.29', 'accepts a bare semver tag'],
  ];
  for (const [input, want, name] of cases) {
    assert.equal(parseReleaseVersion(input), want, name);
  }

  for (const invalid of ['', 'latest', 'v2.4', '2.4.29-beta', 'v2.4.29.1', '../2.4.29']) {
    assert.throws(() => parseReleaseVersion(invalid), /unsupported release tag/);
  }

  const comparisons: Array<[string, string, number]> = [
    ['2.4.28', '2.4.29', -1],
    ['2.4.29', '2.4.29', 0],
    ['2.10.0', '2.9.9', 1],
    ['3.0.0', '2.99.99', 1],
  ];
  for (const [left, right, want] of comparisons) {
    assert.equal(compareVersions(left, right), want, `${left} vs ${right}`);
  }
});

test('silent NSIS apply asks electron-builder to relaunch after replace', async () => {
  const cases: Array<{ flag: string; reason: string }> = [
    { flag: '/S', reason: 'silent so the wizard never appears' },
    { flag: '--updated', reason: 'NSIS treats this as a replace of a running install' },
    { flag: '--force-run', reason: 'assisted silent installs skip the finish-page Run checkbox' },
  ];
  const spawned: Array<{ command: string; args: readonly string[]; options: SpawnOptions }> = [];
  let unrefs = 0;
  await spawnVerifiedInstaller('C:\\updates\\ClipHub.Studio.Setup.2.4.30.exe', (command, args, options) => {
    spawned.push({ command, args, options });
    const child = Object.assign(new EventEmitter(), { unref: () => { unrefs += 1; } });
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  assert.deepEqual(spawned, [{
    command: 'C:\\updates\\ClipHub.Studio.Setup.2.4.30.exe',
    args: cases.map((row) => row.flag),
    options: { detached: true, stdio: 'ignore', windowsHide: true },
  }]);
  assert.equal(unrefs, 1);

  const desktopDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(desktopDirectory, 'package.json'), 'utf8'));
  assert.equal(manifest.build.nsis.include, 'build/installer.nsh');
  const nsis = fs.readFileSync(path.join(desktopDirectory, 'build', 'installer.nsh'), 'utf8').replaceAll('\r\n', '\n');
  const nsisLines = nsis.split('\n').map((line) => line.trim());
  assert.equal(
    nsisLines.some((line) => line.startsWith('!insertmacro StartApp')),
    false,
    'StartApp redeclares Var startAppArgs when installSection expands doStartApp',
  );
  const launch = '${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"';
  const required = [
    '!macro customInstall',
    '${if} ${isUpdated}',
    '${andIf} ${Silent}',
    '${ifNot} ${isForceRun}',
    'HideWindow',
    launch,
  ];
  for (const token of required) {
    assert.equal(nsis.includes(token), true, token);
  }
  const forceRunAt = nsis.indexOf('${ifNot} ${isForceRun}');
  const launchAt = nsis.indexOf(launch);
  const endIfAt = nsis.indexOf('${endIf}', forceRunAt);
  assert.notEqual(forceRunAt, -1);
  assert.ok(launchAt > forceRunAt && launchAt < endIfAt, 'ExecShellAsUser must sit inside ifNot isForceRun');
});

test('builds installer URLs only for the release contract', () => {
  assert.equal(installerAssetName('v2.4.29'), 'ClipHub.Studio.Setup.2.4.29.exe');
  assert.equal(
    releaseDownloadUrl('2.4.29', 'ClipHub.Studio.Setup.2.4.29.exe'),
    'https://github.com/rechedev9/cliphub/releases/download/v2.4.29/ClipHub.Studio.Setup.2.4.29.exe',
  );
  assert.equal(
    releaseDownloadUrl('2.4.29', 'SHA256SUMS.txt'),
    'https://github.com/rechedev9/cliphub/releases/download/v2.4.29/SHA256SUMS.txt',
  );
  assert.throws(
    () => releaseDownloadUrl('2.4.29', 'malware.exe'),
    /unexpected release asset/,
  );
});

test('landing download URL matches the desktop version', () => {
  const desktopDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const version = JSON.parse(fs.readFileSync(path.join(desktopDirectory, 'package.json'), 'utf8')).version;
  assert.equal(typeof version, 'string');
  const installer = installerAssetName(version);
  const downloadUrl = releaseDownloadUrl(version, installer);
  const landing = fs.readFileSync(path.join(desktopDirectory, '..', 'landing', 'lib', 'site.ts'), 'utf8');
  assert.equal(landing.includes(downloadUrl), true, downloadUrl);
  assert.equal(landing.includes(`export const RELEASE_VERSION = "v${version}"`), true, version);
});

test('reads GitHub latest JSON and SHA256SUMS.txt entries', () => {
  assert.equal(
    parseGithubLatestRelease(JSON.stringify({ tag_name: 'v2.4.30', draft: false, prerelease: false })),
    '2.4.30',
  );
  for (const body of [
    '{',
    JSON.stringify({ tag_name: 'nightly' }),
    JSON.stringify({ tag_name: 'v2.4.30', prerelease: true }),
    JSON.stringify({ tag_name: 'v2.4.30', draft: true }),
    JSON.stringify({ name: 'v2.4.30' }),
  ]) {
    assert.throws(() => parseGithubLatestRelease(body));
  }

  const sums = [
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  ClipHub.Studio.Setup.2.4.30.exe',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  ClipHub.Studio.Setup.2.4.30.exe.blockmap',
  ].join('\n');
  assert.equal(
    checksumForFile(sums, 'ClipHub.Studio.Setup.2.4.30.exe'),
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  );
  assert.throws(() => checksumForFile(sums, 'other.exe'), /missing/);
  assert.throws(() => checksumForFile('not a checksum', 'ClipHub.Studio.Setup.2.4.30.exe'));
  assert.equal(
    digestMatches(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ),
    true,
  );
  assert.equal(
    digestMatches(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdee',
    ),
    false,
  );
});

test('controller reports current, available, verified ready, and apply', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const digest = createHash('sha256').update(payload).digest('hex');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest,
  });

  const controller = new AppUpdateController(fake.host);
  const seen: AppUpdateStatus['state'][] = [];
  controller.subscribe((status) => seen.push(status.state));

  await controller.check();
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.available,
    version: '2.4.29',
    currentVersion: '2.4.28',
  });

  await controller.install();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });
  assert.equal(fake.spawned.length, 0);
  assert.equal(fake.quit, 0);

  await controller.check({ quiet: true });
  assert.equal(controller.status().state, APP_UPDATE_STATE.ready);

  await controller.install();
  assert.equal(fake.spawned.length, 1);
  assert.match(fake.spawned[0] ?? '', /ClipHub\.Studio\.Setup\.2\.4\.29\.exe$/);
  assert.equal(fake.quit, 1);
  assert.ok(seen.includes(APP_UPDATE_STATE.downloading));
  assert.ok(seen.includes(APP_UPDATE_STATE.installing));
});

test('a background check downloads and verifies a new version without showing the steps, and waits for the restart', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  const controller = new AppUpdateController(fake.host);
  const seen: AppUpdateStatus['state'][] = [];
  controller.subscribe((status) => seen.push(status.state));
  await controller.checkInBackground();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });
  assert.deepEqual(seen, [APP_UPDATE_STATE.ready], 'the button goes straight to Reiniciar');
  assert.equal(fs.existsSync(path.join(fake.host.updatesDirectory, 'ClipHub.Studio.Setup.2.4.29.exe')), true);
  assert.equal(fake.spawned.length, 0, 'never installs without the user');

  await controller.install();
  assert.equal(fake.spawned.length, 1);
  assert.equal(fake.quit, 1);
});

test('a background check on the current version downloads nothing', async (t) => {
  const fake = makeHost(t, { currentVersion: '2.4.29', latest: '2.4.29', installer: Buffer.from('unused'), digest: '00'.repeat(32) });
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  assert.equal(controller.status().state, APP_UPDATE_STATE.current);
  assert.equal(fake.downloads, 0);
});

test('a verified installer left by an earlier launch is used again instead of downloaded again', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  await new AppUpdateController(fake.host).checkInBackground();
  assert.equal(fake.downloads, 1);

  const relaunched = new AppUpdateController(fake.host);
  await relaunched.checkInBackground();
  assert.deepEqual(relaunched.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });
  assert.equal(fake.downloads, 1, 'the second launch reuses the file on disk');

  fs.writeFileSync(path.join(fake.host.updatesDirectory, 'ClipHub.Studio.Setup.2.4.29.exe'), 'tampered');
  const tampered = new AppUpdateController(fake.host);
  await tampered.checkInBackground();
  assert.equal(fake.downloads, 2, 'a file that no longer matches SHA256SUMS.txt is downloaded again');
  assert.equal(tampered.status().state, APP_UPDATE_STATE.ready);
});

for (const failure of ['download', 'verify'] as const) {
  test(`a background ${failure} failure offers the update, is not retried every few hours, and a manual retry still works`, async (t) => {
    const payload = Buffer.from('cliphub-installer-bytes');
    const digest = createHash('sha256').update(payload).digest('hex');
    const fake = makeHost(t, {
      currentVersion: '2.4.28',
      latest: '2.4.29',
      installer: payload,
      digest: failure === 'verify' ? 'ff'.repeat(32) : digest,
    });
    const working = fake.host.downloadFile;
    if (failure === 'download') {
      fake.host.downloadFile = async (_url, destination) => {
        fake.downloads += 1;
        fs.writeFileSync(destination, 'partial');
        throw new Error('ECONNRESET');
      };
    }
    const reported: UpdateFailurePhase[] = [];
    fake.host.reportError = (phase) => { reported.push(phase); };
    const controller = new AppUpdateController(fake.host);
    const offer = { state: APP_UPDATE_STATE.available, version: '2.4.29', currentVersion: '2.4.28' };
    await controller.checkInBackground();
    assert.deepEqual(controller.status(), offer);
    assert.deepEqual(reported, [failure]);
    assert.equal(fs.existsSync(path.join(fake.host.updatesDirectory, 'ClipHub.Studio.Setup.2.4.29.exe')), false);

    await controller.checkInBackground();
    assert.deepEqual(controller.status(), offer);
    assert.equal(fake.downloads, 1, 'the next scheduled check does not download the same failing version again');
    assert.deepEqual(reported, [failure]);

    fake.host.downloadFile = working;
    fake.sumsDigest = digest;
    await controller.install();
    assert.equal(controller.status().state, APP_UPDATE_STATE.ready);
  });
}

test('a stream render the orchestrator reports blocks the install with a message that names it', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  let work: RunningWork | null = 'render';
  fake.host.runningWork = async () => work;
  const reported: UpdateFailurePhase[] = [];
  fake.host.reportError = (phase) => { reported.push(phase); };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.error,
    message: 'Hay un render en marcha. Reintenta cuando termine para instalar.',
  });
  assert.deepEqual(reported, ['guard']);
  assert.equal(fake.spawned.length, 0);
  assert.equal(fake.quit, 0);

  work = null;
  fake.host.fetchText = async () => { throw new Error('HTTP 503'); };
  await controller.check();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });
  await controller.install();
  assert.equal(fake.spawned.length, 1);
  assert.equal(fake.quit, 1);
});

test('an orchestrator that cannot say whether work runs blocks the install instead of reading as idle', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  fake.host.runningWork = async () => WORK_UNREADABLE;
  const reported: UpdateFailurePhase[] = [];
  fake.host.reportError = (phase) => { reported.push(phase); };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.error,
    message: 'No se ha podido comprobar si hay trabajo en marcha. Reintenta en unos segundos; si sigue, reinicia Studio.',
  });
  assert.deepEqual(reported, ['guard']);
  assert.equal(fake.spawned.length, 0);
  assert.equal(fake.quit, 0);
});

test('a worker the orchestrator does not own is named, and the error closes it and installs', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  const orphan = { image: 'zv-editor.exe', pid: 4120 };
  let alive = [orphan];
  const closed: number[] = [];
  fake.host.strayWorkers = async () => alive;
  fake.host.closeWorkers = async (workers) => {
    closed.push(...workers.map((worker) => worker.pid));
    alive = [];
    return [];
  };
  const reported: UpdateFailurePhase[] = [];
  fake.host.reportError = (phase) => { reported.push(phase); };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.error,
    message: 'Siguen abiertos procesos de Studio sin trabajo: zv-editor.exe (PID 4120). Ciérralos para actualizar.',
    action: 'close-workers',
  });
  assert.deepEqual(reported, ['guard']);
  assert.equal(fake.spawned.length, 0);

  await controller.install();
  assert.deepEqual(closed, [4120]);
  assert.equal(fake.spawned.length, 1);
  assert.equal(fake.quit, 1);
});

test('a worker that cannot be closed says so and points to the Task Manager', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  const orphan = { image: 'zv-recorder.exe', pid: 77 };
  fake.host.strayWorkers = async () => [orphan];
  fake.host.closeWorkers = async (workers) => [...workers];
  const reported: UpdateFailurePhase[] = [];
  fake.host.reportError = (phase) => { reported.push(phase); };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();
  await controller.install();
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.error,
    message: 'No se han podido cerrar zv-recorder.exe (PID 77). Ciérralos desde el Administrador de tareas y reintenta.',
  });
  assert.deepEqual(reported, ['guard', 'guard']);
  assert.equal(fake.spawned.length, 0);
  assert.equal(fake.quit, 0);
});

test('a worker that started a job since the error is not closed', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  let work: RunningWork | null = null;
  fake.host.runningWork = async () => work;
  fake.host.strayWorkers = async () => [{ image: 'zv-editor.exe', pid: 9 }];
  const closed: number[] = [];
  fake.host.closeWorkers = async (workers) => {
    closed.push(...workers.map((worker) => worker.pid));
    return [];
  };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();
  work = 'capture';
  await controller.install();
  assert.deepEqual(closed, []);
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.error,
    message: 'Hay una grabación en marcha. Reintenta cuando termine para instalar.',
  });
});

test('controller treats an equal or older latest tag as current', async (t) => {
  const fake = makeHost(t, {
    currentVersion: '2.4.29',
    latest: '2.4.29',
    installer: Buffer.from('unused'),
    digest: '00'.repeat(32),
  });
  const controller = new AppUpdateController(fake.host);
  await controller.check();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.current, version: '2.4.29' });
});

test('controller stays idle on a quiet check failure and errors on a user check', async (t) => {
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: Buffer.from('unused'),
    digest: '00'.repeat(32),
  });
  fake.host.fetchText = async () => {
    throw new Error('GET https://api.github.com/repos/rechedev9/cliphub/releases/latest: HTTP 503');
  };
  const controller = new AppUpdateController(fake.host);
  await controller.check({ quiet: true });
  assert.equal(controller.status().state, APP_UPDATE_STATE.idle);
  await controller.check();
  assert.equal(controller.status().state, APP_UPDATE_STATE.error);

  const unpackaged = new AppUpdateController({ ...fake.host, isPackaged: false });
  assert.equal(unpackaged.status().state, APP_UPDATE_STATE.unavailable);
  await unpackaged.check();
  assert.equal(unpackaged.status().state, APP_UPDATE_STATE.unavailable);
});

test('a Microsoft Store package leaves updates to the Store', async (t) => {
  const fake = makeHost(t, { currentVersion: '2.4.28', latest: '2.4.29', installer: Buffer.from('unused'), digest: '00'.repeat(32) });
  const controller = new AppUpdateController({ ...fake.host, storePackaged: true });
  assert.equal(controller.status().state, APP_UPDATE_STATE.store);
  await controller.check();
  await controller.checkInBackground();
  await controller.install();
  assert.equal(controller.status().state, APP_UPDATE_STATE.store);
});

test('controller rejects a hash mismatch without leaving an installer', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: 'ff'.repeat(32),
  });
  const controller = new AppUpdateController(fake.host);
  await controller.check();
  await controller.install();
  assert.equal(controller.status().state, APP_UPDATE_STATE.error);
  const destination = path.join(fake.host.updatesDirectory, 'ClipHub.Studio.Setup.2.4.29.exe');
  assert.equal(fs.existsSync(destination), false);
  assert.equal(fake.spawned.length, 0);
  assert.equal(fake.quit, 0);
});

for (const phase of ['check', 'checksum', 'download', 'verify', 'apply'] as const) {
  test(`updater reports the original ${phase} failure for remote diagnostics`, async (t) => {
    const payload = Buffer.from('installer');
    const fake = makeHost(t, {
      currentVersion: '2.4.59', latest: '2.4.60', installer: payload,
      digest: phase === 'verify' ? 'ff'.repeat(32) : createHash('sha256').update(payload).digest('hex'),
    });
    const reported: Array<{ phase: UpdateFailurePhase; error: unknown }> = [];
    fake.host.reportError = (phase, error) => { reported.push({ phase, error }); };
    const failure = new Error('EPERM: update failed');
    const fetch = fake.host.fetchText;
    fake.host.fetchText = async (url, options) => {
      if (phase === 'check' || (phase === 'checksum' && url.endsWith('SHA256SUMS.txt'))) throw failure;
      return fetch(url, options);
    };
    if (phase === 'download') fake.host.downloadFile = async () => { throw failure; };
    if (phase === 'apply') fake.host.spawnInstaller = async () => { throw failure; };
    const controller = new AppUpdateController(fake.host);
    await controller.check({ quiet: phase === 'check' });
    if (phase !== 'check') await controller.install();
    if (phase === 'apply') await controller.install();
    assert.equal(reported.length, 1);
    assert.equal(reported[0].phase, phase);
    if (phase !== 'verify') assert.equal(reported[0].error, failure);
    else assert.match(String(reported[0].error), /sha256 mismatch/);
    assert.equal(controller.status().state, phase === 'check' ? APP_UPDATE_STATE.idle : APP_UPDATE_STATE.error);
    assert.equal(fake.quit, 0);
  });
}

test('a diagnostic callback failure does not replace the update error', async (t) => {
  const fake = makeHost(t, { currentVersion: '2.4.59', latest: '2.4.60', installer: Buffer.from('unused'), digest: '00'.repeat(32) });
  fake.host.fetchText = async () => { throw new Error('HTTP 403'); };
  fake.host.reportError = () => { throw new Error('diagnostics unavailable'); };
  const controller = new AppUpdateController(fake.host);
  await controller.check();
  const status = controller.status();
  assert.equal(status.state, APP_UPDATE_STATE.error);
  if (status.state === APP_UPDATE_STATE.error) assert.match(status.message, /GitHub ha limitado/);
});

test('CLIPHUB_UPDATE_FEED is honored only for a loopback http base URL', () => {
  const accepted: Array<[string, string]> = [
    ['http://127.0.0.1:8765', 'http://127.0.0.1:8765'],
    ['http://localhost:8765/', 'http://localhost:8765'],
    [' http://127.0.0.1:8765/qa/ ', 'http://127.0.0.1:8765/qa'],
  ];
  for (const [value, want] of accepted) {
    const lines: string[] = [];
    assert.equal(updateFeedBase(value, (line) => lines.push(line)), want, value);
    assert.equal(lines.length, 1, value);
    assert.match(lines[0] ?? '', new RegExp(`^\\[update\\] local update feed active: ${want.replaceAll('.', '\\.')}\\n$`));
  }

  for (const value of [undefined, '', '   ']) {
    const lines: string[] = [];
    assert.equal(updateFeedBase(value, (line) => lines.push(line)), null);
    assert.deepEqual(lines, [], 'no feed set logs nothing');
  }

  for (const value of [
    'https://127.0.0.1:8765',
    'http://example.com:8765',
    'http://192.168.1.20:8765',
    'http://127.0.0.1.example.com:8765',
    'http://localhost.example.com:8765',
    'http://user:secret@127.0.0.1:8765',
    'http://127.0.0.1:8765/?next=https://example.com',
    'file:///C:/feed',
    'not a url',
  ]) {
    const lines: string[] = [];
    assert.equal(updateFeedBase(value, (line) => lines.push(line)), null, value);
    assert.equal(lines.length, 1, value);
    assert.match(lines[0] ?? '', /^\[update\] CLIPHUB_UPDATE_FEED ignored: only http:\/\/127\.0\.0\.1 or http:\/\/localhost is allowed\n$/, value);
    assert.equal((lines[0] ?? '').includes('secret'), false, 'the ignored value is never echoed');
  }
});

test('a local update feed serves the latest release, SHA256SUMS.txt and the installer', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const digest = createHash('sha256').update(payload).digest('hex');
  const fake = makeHost(t, { currentVersion: '2.4.28', latest: '2.4.29', installer: payload, digest });
  const feed = 'http://127.0.0.1:8765';
  const fetched: string[] = [];
  const downloaded: string[] = [];
  const download = fake.host.downloadFile;
  const host: AppUpdateHost = {
    ...fake.host,
    feedBase: feed,
    fetchText: async (url) => {
      fetched.push(url);
      if (url === `${feed}/releases/latest`) return JSON.stringify({ tag_name: 'v2.4.29' });
      if (url === `${feed}/releases/download/v2.4.29/SHA256SUMS.txt`) {
        return `${digest}  ClipHub.Studio.Setup.2.4.29.exe\n`;
      }
      throw new Error(`unexpected fetch ${url}`);
    },
    downloadFile: async (url, destination, options) => {
      downloaded.push(url);
      return download(url, destination, options);
    },
  };
  const controller = new AppUpdateController(host);
  await controller.checkInBackground();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });
  assert.deepEqual(fetched, [`${feed}/releases/latest`, `${feed}/releases/download/v2.4.29/SHA256SUMS.txt`]);
  assert.deepEqual(downloaded, [`${feed}/releases/download/v2.4.29/ClipHub.Studio.Setup.2.4.29.exe`]);
});

function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => {};
  const wait = new Promise<void>((resolve) => { open = resolve; });
  return { wait, open };
}

test('Actualizar during a quiet background download shows the download and installs when it ends', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  const download = fake.host.downloadFile;
  const started = gate();
  const release = gate();
  fake.host.downloadFile = async (url, destination, options) => {
    options?.onProgress?.(43, 100);
    started.open();
    await release.wait;
    return download(url, destination, options);
  };
  const controller = new AppUpdateController(fake.host);
  await controller.check();
  const seen: AppUpdateStatus[] = [];
  controller.subscribe((status) => seen.push(status));
  const background = controller.checkInBackground();
  await started.wait;
  assert.equal(seen.length, 0, 'the background download is quiet until the click');

  const click = controller.install();
  assert.deepEqual(controller.status(), {
    state: APP_UPDATE_STATE.downloading, version: '2.4.29', received: 43, total: 100,
  });
  release.open();
  await Promise.all([background, click]);
  assert.equal(fake.spawned.length, 1, 'installs with no second click');
  assert.equal(fake.quit, 1);
  assert.deepEqual(seen.map((status) => status.state), [
    APP_UPDATE_STATE.downloading, APP_UPDATE_STATE.ready, APP_UPDATE_STATE.installing,
  ]);
});

test('Actualizar during a quiet background check shows the check, then the download, then installs', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  const controller = new AppUpdateController(fake.host);
  await controller.check();
  const fetch = fake.host.fetchText;
  const started = gate();
  const release = gate();
  fake.host.fetchText = async (url, options) => {
    if (url.endsWith('/releases/latest')) {
      started.open();
      await release.wait;
    }
    return fetch(url, options);
  };
  const seen: AppUpdateStatus['state'][] = [];
  controller.subscribe((status) => seen.push(status.state));
  const background = controller.checkInBackground();
  await started.wait;

  const click = controller.install();
  assert.equal(controller.status().state, APP_UPDATE_STATE.checking);
  release.open();
  await Promise.all([background, click]);
  assert.equal(fake.spawned.length, 1);
  assert.equal(fake.quit, 1);
  assert.deepEqual(seen.slice(0, 2), [APP_UPDATE_STATE.checking, APP_UPDATE_STATE.downloading]);
  assert.deepEqual(seen.slice(-2), [APP_UPDATE_STATE.ready, APP_UPDATE_STATE.installing]);
});

test('a failed background download after the click shows the error instead of a silent offer', async (t) => {
  const fake = makeHost(t, { currentVersion: '2.4.28', latest: '2.4.29', installer: Buffer.from('x'), digest: '00'.repeat(32) });
  const started = gate();
  const release = gate();
  fake.host.downloadFile = async () => {
    started.open();
    await release.wait;
    throw new Error('ECONNRESET');
  };
  const controller = new AppUpdateController(fake.host);
  await controller.check();
  const background = controller.checkInBackground();
  await started.wait;
  const click = controller.install();
  release.open();
  await Promise.all([background, click]);
  assert.equal(controller.status().state, APP_UPDATE_STATE.error);
  assert.equal(fake.spawned.length, 0);
});

test('Buscar actualizaciones during a scheduled check shows Comprobando and ends in a visible state', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const fake = makeHost(t, {
    currentVersion: '2.4.29',
    latest: '2.4.29',
    installer: payload,
    digest: createHash('sha256').update(payload).digest('hex'),
  });
  const fetch = fake.host.fetchText;
  const held = gate();
  let calls = 0;
  fake.host.fetchText = async (url, options) => {
    calls += 1;
    if (calls === 1) await held.wait;
    return fetch(url, options);
  };
  const controller = new AppUpdateController(fake.host);
  const seen: AppUpdateStatus['state'][] = [];
  controller.subscribe((status) => seen.push(status.state));
  const background = controller.checkInBackground();
  const manual = controller.check();
  await Promise.resolve();
  assert.equal(controller.status().state, APP_UPDATE_STATE.checking, 'the click shows Comprobando at once');
  held.open();
  await Promise.all([background, manual]);
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.current, version: '2.4.29' });
  assert.equal(seen[0], APP_UPDATE_STATE.checking);
});

test('Buscar actualizaciones shows the cause of a failure in the message', async (t) => {
  const fake = makeHost(t, {
    currentVersion: '2.4.28',
    latest: '2.4.29',
    installer: Buffer.from('unused'),
    digest: '00'.repeat(32),
  });
  const cases: Array<[Error, RegExp]> = [
    [new Error('GET https://api.github.com/repos/rechedev9/cliphub/releases/latest: HTTP 503'), /HTTP 503/],
    [new Error('getaddrinfo ENOTFOUND api.github.com'), /ENOTFOUND/],
    [new Error('EPERM: operation not permitted'), /EPERM/],
  ];
  for (const [failure, cause] of cases) {
    fake.host.fetchText = async () => { throw failure; };
    const controller = new AppUpdateController(fake.host);
    await controller.check();
    const status = controller.status();
    assert.equal(status.state, APP_UPDATE_STATE.error);
    assert.match(status.state === APP_UPDATE_STATE.error ? status.message : '', cause, failure.message);
  }
});

test('a failed background download of the next version keeps the ready installer, and Reiniciar installs it', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const digest = createHash('sha256').update(payload).digest('hex');
  const fake = makeHost(t, { currentVersion: '2.4.28', latest: '2.4.29', installer: payload, digest });
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });

  fake.host.fetchText = async (url) => {
    if (url === 'https://api.github.com/repos/rechedev9/cliphub/releases/latest') return JSON.stringify({ tag_name: 'v2.4.30' });
    if (url === 'https://github.com/rechedev9/cliphub/releases/download/v2.4.30/SHA256SUMS.txt') {
      return `${digest}  ClipHub.Studio.Setup.2.4.30.exe\n`;
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  fake.host.downloadFile = async (_url, destination) => {
    fs.writeFileSync(destination, 'partial');
    throw new Error('ECONNRESET');
  };
  await controller.checkInBackground();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.29' });
  assert.equal(fs.existsSync(path.join(fake.host.updatesDirectory, 'ClipHub.Studio.Setup.2.4.30.exe')), false);

  await controller.install();
  assert.deepEqual(fake.spawned, [path.join(fake.host.updatesDirectory, 'ClipHub.Studio.Setup.2.4.29.exe')]);
  assert.equal(fs.existsSync(fake.spawned[0] ?? ''), true, 'the installer of 2.4.29 is still on disk');
  assert.equal(fake.quit, 1);
});

test('a verified download of the next version replaces the older installer', async (t) => {
  const payload = Buffer.from('cliphub-installer-bytes');
  const digest = createHash('sha256').update(payload).digest('hex');
  const fake = makeHost(t, { currentVersion: '2.4.28', latest: '2.4.29', installer: payload, digest });
  await new AppUpdateController(fake.host).checkInBackground();
  const next = makeHost(t, { currentVersion: '2.4.28', latest: '2.4.30', installer: payload, digest });
  const controller = new AppUpdateController({ ...next.host, updatesDirectory: fake.host.updatesDirectory });
  await controller.checkInBackground();
  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.ready, version: '2.4.30' });
  assert.deepEqual(fs.readdirSync(fake.host.updatesDirectory), ['ClipHub.Studio.Setup.2.4.30.exe']);
});

function makeHost(
  t: { after: (fn: () => void) => void },
  input: { currentVersion: string; latest: string; installer: Buffer; digest: string },
): {
  host: AppUpdateHost;
  spawned: string[];
  quit: number;
  downloads: number;
  sumsDigest: string;
} {
  const updatesDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-update-'));
  t.after(() => fs.rmSync(updatesDirectory, { recursive: true, force: true }));
  const spawned: string[] = [];
  const fake = {
    spawned,
    quit: 0,
    downloads: 0,
    sumsDigest: input.digest,
    host: {
      currentVersion: input.currentVersion,
      isPackaged: true,
      platform: 'win32' as const,
      userAgent: `ClipHub-Studio/${input.currentVersion}`,
      updatesDirectory,
      fetchText: async (url: string): Promise<string> => {
        if (url === 'https://api.github.com/repos/rechedev9/cliphub/releases/latest') {
          return JSON.stringify({ tag_name: `v${input.latest}` });
        }
        if (url === `https://github.com/rechedev9/cliphub/releases/download/v${input.latest}/SHA256SUMS.txt`) {
          return `${fake.sumsDigest}  ClipHub.Studio.Setup.${input.latest}.exe\n`;
        }
        throw new Error(`unexpected fetch ${url}`);
      },
      downloadFile: async (_url: string, destination: string): Promise<string> => {
        fake.downloads += 1;
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, input.installer);
        return createHash('sha256').update(input.installer).digest('hex');
      },
      spawnInstaller: async (installerPath: string): Promise<void> => {
        spawned.push(installerPath);
      },
      runningWork: async (): Promise<RunningWork | null> => null,
      strayWorkers: async (): Promise<StrayWorker[]> => [],
      closeWorkers: async (): Promise<StrayWorker[]> => [],
      quitApp: (): void => {
        fake.quit += 1;
      },
      log: (): void => {},
    } satisfies AppUpdateHost,
  };
  return fake;
}

test('the close-workers action matches the one the web UI reads', () => {
  const declared = (file: string): string | undefined => {
    const source = fs.readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
    return /const CLOSE_WORKERS_ACTION = '([^']+)'/.exec(source)?.[1];
  };
  const desktop = declared('./app-update.ts');
  assert.ok(desktop);
  assert.equal(declared('../../web/lib/app-update.ts'), desktop);
});
