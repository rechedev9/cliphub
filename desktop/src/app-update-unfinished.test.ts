import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
  APP_UPDATE_STATE,
  AppUpdateController,
  type AppUpdateHost,
  type UpdateFailurePhase,
} from './app-update.ts';
import type { StrayWorker } from './studio-jobs.ts';
import type { RunningWork } from './studio-work.ts';

test('a start still on the old version after an install of a newer one tells the user and reports it', (t) => {
  const fake = makeHost(t, '2.4.28');
  fs.writeFileSync(fake.host.installMarkerPath, JSON.stringify({ version: '2.4.29' }));

  const controller = new AppUpdateController(fake.host);

  const status = controller.status();
  assert.equal(status.state, APP_UPDATE_STATE.error);
  assert.match(status.state === APP_UPDATE_STATE.error ? status.message : '', /La actualización a 2\.4\.29 no se completó/);
  assert.ok(status.state === APP_UPDATE_STATE.error && status.message.includes(fake.host.diagnosticLogPath));
  assert.ok(status.state === APP_UPDATE_STATE.error
    && status.message.includes('https://github.com/rechedev9/cliphub/releases/tag/v2.4.29'));
  assert.deepEqual(fake.reported.map((row) => row.phase), ['install']);
  assert.equal(fs.existsSync(fake.host.installMarkerPath), false);
});

test('a start on the version the installer brought clears the marker without a word', (t) => {
  const fake = makeHost(t, '2.4.29');
  fs.writeFileSync(fake.host.installMarkerPath, JSON.stringify({ version: '2.4.29' }));

  const controller = new AppUpdateController(fake.host);

  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.idle });
  assert.deepEqual(fake.reported, []);
  assert.equal(fs.existsSync(fake.host.installMarkerPath), false);
});

test('a start with no marker stays idle and reports nothing', (t) => {
  const fake = makeHost(t, '2.4.28');

  const controller = new AppUpdateController(fake.host);

  assert.deepEqual(controller.status(), { state: APP_UPDATE_STATE.idle });
  assert.deepEqual(fake.reported, []);
});

test('Reiniciar writes the marker before the installer starts', async (t) => {
  const fake = makeHost(t, '2.4.28', '2.4.29');
  let markerAtSpawn: unknown = null;
  fake.host.spawnInstaller = async (): Promise<void> => {
    markerAtSpawn = JSON.parse(fs.readFileSync(fake.host.installMarkerPath, 'utf8'));
  };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();

  assert.deepEqual(markerAtSpawn, { version: '2.4.29' });
  assert.equal(fake.quits(), 1);
});

test('an installer that cannot start leaves no marker behind', async (t) => {
  const fake = makeHost(t, '2.4.28', '2.4.29');
  fake.host.spawnInstaller = async (): Promise<void> => {
    throw new Error('spawn EACCES');
  };
  const controller = new AppUpdateController(fake.host);
  await controller.checkInBackground();
  await controller.install();

  assert.equal(controller.status().state, APP_UPDATE_STATE.error);
  assert.equal(fs.existsSync(fake.host.installMarkerPath), false);
  assert.equal(fake.quits(), 0);
});

test('the scheduled check does not hide the unfinished install notice', async (t) => {
  const fake = makeHost(t, '2.4.28', '2.4.29');
  fs.writeFileSync(fake.host.installMarkerPath, JSON.stringify({ version: '2.4.29' }));
  const controller = new AppUpdateController(fake.host);

  await controller.checkInBackground();

  assert.equal(controller.status().state, APP_UPDATE_STATE.error);
  await controller.check();
  assert.equal(controller.status().state, APP_UPDATE_STATE.available);
});

function makeHost(
  t: { after: (fn: () => void) => void },
  currentVersion: string,
  latest = currentVersion,
): {
  host: AppUpdateHost & { installMarkerPath: string; diagnosticLogPath: string };
  reported: Array<{ phase: UpdateFailurePhase; error: unknown }>;
  quits: () => number;
} {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-update-marker-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const reported: Array<{ phase: UpdateFailurePhase; error: unknown }> = [];
  const installer = Buffer.from('cliphub-installer-bytes');
  const digest = createHash('sha256').update(installer).digest('hex');
  let quits = 0;
  return {
    reported,
    quits: () => quits,
    host: {
      currentVersion,
      isPackaged: true,
      platform: 'win32',
      userAgent: `ClipHub-Studio/${currentVersion}`,
      updatesDirectory: path.join(userData, 'updates'),
      installMarkerPath: path.join(userData, 'update-installing.json'),
      diagnosticLogPath: path.join(userData, 'studio.log'),
      fetchText: async (url: string): Promise<string> => {
        if (url.endsWith('/releases/latest')) return JSON.stringify({ tag_name: `v${latest}` });
        if (url.endsWith('/SHA256SUMS.txt')) return `${digest}  ClipHub.Studio.Setup.${latest}.exe\n`;
        throw new Error(`unexpected fetch ${url}`);
      },
      downloadFile: async (_url: string, destination: string): Promise<string> => {
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, installer);
        return digest;
      },
      spawnInstaller: async (): Promise<void> => {},
      runningWork: async (): Promise<RunningWork | null> => null,
      strayWorkers: async (): Promise<StrayWorker[]> => [],
      closeWorkers: async (): Promise<StrayWorker[]> => [],
      quitApp: (): void => {
        quits += 1;
      },
      log: (): void => {},
      reportError: (phase, error): void => {
        reported.push({ phase, error });
      },
    },
  };
}
