import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DataFolderController, type DataFolderHost } from './data-folder-controller.ts';
import { currentDataFolder, readDataLocation } from './data-folder.ts';

interface Fixture {
  controller: DataFolderController;
  host: DataFolderHost;
  dataDir: string;
  disk: string;
  events: string[];
  settled: Promise<void>;
}

function fixture(t: { after(run: () => void): void }, overrides: Partial<DataFolderHost> = {}): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-data-controller-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const userData = path.join(root, 'profile');
  const dataDir = path.join(userData, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'jobs.db'), 'database');
  const disk = path.join(root, 'disk');
  const events: string[] = [];
  let settle = (): void => {};
  const settled = new Promise<void>((resolve) => { settle = resolve; });
  const host: DataFolderHost = {
    paths: { dataDir, locationFile: path.join(userData, 'data-location.json'), manifestFile: path.join(userData, 'manifest.json') },
    forbidden: [userData],
    pickFolder: async () => disk,
    confirm: async () => true,
    inform: (message) => { events.push(message); settle(); },
    blocker: async () => null,
    pauseServices: async () => { events.push('pause'); },
    resumeServices: () => { events.push('resume'); },
    progress: () => {},
    moveStarted: () => { events.push('start'); },
    moveFinished: () => { events.push('finish'); },
    log: () => {},
    ...overrides,
  };
  return { controller: new DataFolderController(host), host, dataDir, disk, events, settled };
}

test('refuses to move while work is running, also when it starts during the question', async (t) => {
  let asked = 0;
  const running = fixture(t, { blocker: async () => 'Hay un render en marcha.' });
  assert.deepEqual(await running.controller.choose(), { ok: false, error: 'Hay un render en marcha.' });

  const late = fixture(t, { blocker: async () => (++asked === 1 ? null : 'Hay una grabación en marcha.') });
  assert.deepEqual(await late.controller.choose(), { ok: false, error: 'Hay una grabación en marcha.' });
  assert.deepEqual([...running.events, ...late.events], []);
  assert.equal(currentDataFolder(late.dataDir), late.dataDir);
  assert.equal(late.controller.moving(), false);
});

test('stops the services, moves, restarts them and deletes the original only after a yes', async (t) => {
  let answer = true;
  const app = fixture(t, { confirm: async () => answer });
  assert.deepEqual(await app.controller.choose(), { ok: true });
  assert.equal(app.controller.moving(), true);
  await app.settled;

  assert.deepEqual(app.events, ['start', 'pause', 'finish', 'resume', 'Biblioteca movida']);
  assert.equal(currentDataFolder(app.dataDir), app.disk);
  const original = readDataLocation(app.host.paths.locationFile).original ?? '';
  answer = false;
  assert.deepEqual(await app.controller.deleteOriginal(), { ok: true });
  assert.equal(fs.existsSync(path.join(original, 'jobs.db')), true);
  answer = true;
  assert.deepEqual(await app.controller.deleteOriginal(), { ok: true });
  assert.equal(fs.existsSync(original), false);
});

test('a failed move restarts Studio on the original folder and says so', async (t) => {
  const app = fixture(t, { pauseServices: async () => { throw new Error('no se detiene'); } });
  await app.controller.choose();
  await app.settled;

  assert.deepEqual(app.events, ['start', 'finish', 'resume', 'No se ha podido mover la biblioteca']);
  assert.equal(currentDataFolder(app.dataDir), app.dataDir);
  assert.equal(app.controller.moving(), false);
});

test('choosing a folder for a missing disk takes a library, and an empty one only after a yes', async (t) => {
  let answer = false;
  const app = fixture(t, { confirm: async () => answer });
  assert.equal(await app.controller.chooseForMissingDisk(), false);
  assert.equal(currentDataFolder(app.dataDir), app.dataDir);
  fs.mkdirSync(app.disk);
  fs.writeFileSync(path.join(app.disk, 'jobs.db'), 'moved');
  fs.rmSync(app.dataDir, { recursive: true });

  assert.equal(await app.controller.chooseForMissingDisk(), true);
  assert.equal(fs.readFileSync(path.join(app.dataDir, 'jobs.db'), 'utf8'), 'moved');
  fs.rmSync(path.join(app.disk, 'jobs.db'));
  answer = true;
  assert.equal(await app.controller.chooseForMissingDisk(), true);
  assert.equal(currentDataFolder(app.dataDir), path.join(app.disk, 'SocialPro Studio'));
});

test('a missing disk can be replaced by the original copy after a yes, and a network folder is refused', async (t) => {
  let answer = false;
  let picked = '\\\\server\\share';
  const app = fixture(t, { confirm: async () => answer, pickFolder: async () => picked });
  assert.equal(await app.controller.chooseForMissingDisk(), false);
  assert.deepEqual(app.events, ['No se ha podido usar esa carpeta']);
  answer = true;
  picked = app.disk;
  await app.controller.choose();
  while (app.controller.moving()) await new Promise((resolve) => setTimeout(resolve, 10));
  fs.renameSync(app.disk, `${app.disk}-unplugged`);

  answer = false;
  assert.equal(await app.controller.useOriginalForMissingDisk(), false);
  assert.equal(currentDataFolder(app.dataDir), app.disk);
  answer = true;
  assert.equal(await app.controller.useOriginalForMissingDisk(), true);
  assert.equal(fs.readFileSync(path.join(app.dataDir, 'jobs.db'), 'utf8'), 'database');
});

test('the moved library is offered again after going back to the original copy', async (t) => {
  let picked = '';
  const app = fixture(t, { pickFolder: async () => picked });
  picked = app.disk;
  const profile = path.dirname(app.dataDir);
  await app.controller.choose();
  await app.settled;
  fs.writeFileSync(path.join(app.disk, 'jobs.db'), 'database with new matches');
  fs.renameSync(app.disk, `${app.disk}-unplugged`);
  assert.equal(await app.controller.useOriginalForMissingDisk(), true);
  assert.equal(currentDataFolder(app.dataDir), app.dataDir);
  fs.renameSync(`${app.disk}-unplugged`, app.disk);
  app.events.length = 0;

  assert.deepEqual(await app.controller.choose(), { ok: true });
  while (app.controller.moving()) await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(app.events, ['start', 'pause', 'finish', 'resume', 'Biblioteca cambiada']);
  assert.equal(fs.readFileSync(path.join(app.dataDir, 'jobs.db'), 'utf8'), 'database with new matches');
  assert.equal(fs.readFileSync(path.join(profile, 'data-original', 'jobs.db'), 'utf8'), 'database');
  assert.equal(readDataLocation(app.host.paths.locationFile).original, path.join(profile, 'data-original'));
  assert.equal((await app.controller.deleteOriginal()).ok, false);

  picked = path.join(profile, 'data-original');
  assert.deepEqual(await app.controller.choose(), { ok: true });
  while (app.controller.moving()) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(currentDataFolder(app.dataDir), app.dataDir);
  assert.equal(fs.readFileSync(path.join(app.dataDir, 'jobs.db'), 'utf8'), 'database');
  assert.equal(fs.readFileSync(path.join(app.disk, 'jobs.db'), 'utf8'), 'database with new matches');
});

test('a folder that already holds a library is opened instead of receiving a copy', async (t) => {
  let picked = '';
  const app = fixture(t, { pickFolder: async () => picked });
  picked = app.disk;
  await app.controller.choose();
  await app.settled;
  const fresh = path.join(path.dirname(app.disk), 'fresh');
  fs.mkdirSync(fresh);
  fs.renameSync(app.disk, `${app.disk}-unplugged`);
  picked = fresh;
  assert.equal(await app.controller.chooseForMissingDisk(), true);
  fs.renameSync(`${app.disk}-unplugged`, app.disk);
  app.events.length = 0;

  picked = app.disk;
  assert.deepEqual(await app.controller.choose(), { ok: true });
  while (app.controller.moving()) await new Promise((resolve) => setTimeout(resolve, 10));

  assert.deepEqual(app.events, ['start', 'pause', 'finish', 'resume', 'Biblioteca cambiada']);
  assert.equal(currentDataFolder(app.dataDir), app.disk);
  assert.equal(fs.readFileSync(path.join(app.dataDir, 'jobs.db'), 'utf8'), 'database');
  assert.equal(fs.existsSync(path.join(fresh, 'SocialPro Studio', 'jobs.db')), true);
});
