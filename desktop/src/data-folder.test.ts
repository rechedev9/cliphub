import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  checkDataFolder, copyLibrary, currentDataFolder, deleteOriginalCopy, linkDataFolder, planMove,
  readDataLocation, startEmptyLibrary, switchDataFolder, type DataPaths, type MovePlan,
} from './data-folder.ts';

interface Studio {
  root: string;
  paths: DataPaths;
  disk: string;
}

function studio(t: { after(run: () => void): void }): Studio {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-data-folder-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const userData = path.join(root, 'profile');
  const dataDir = path.join(userData, 'data');
  write(path.join(dataDir, 'jobs.db'), 'database');
  write(path.join(dataDir, 'demos', 'one.dem'), 'demo bytes');
  write(path.join(dataDir, 'jobs', 'one', 'renders', 'video.mp4'), 'video bytes');
  write(path.join(dataDir, 'jobs', 'one', 'manifest.json'), JSON.stringify({ path: path.join(dataDir, 'demos', 'one.dem') }));
  write(path.join(dataDir, 'tmp', 'scratch'), 'temporary');
  fs.mkdirSync(path.join(dataDir, 'library'), { recursive: true });
  fs.linkSync(path.join(dataDir, 'demos', 'one.dem'), path.join(dataDir, 'library', 'one.dem'));
  const disk = path.join(root, 'disk');
  fs.mkdirSync(disk);
  return {
    root,
    disk,
    paths: { dataDir, locationFile: path.join(userData, 'data-location.json'), manifestFile: path.join(userData, 'data-move-manifest.json') },
  };
}

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function read(...parts: string[]): string {
  return fs.readFileSync(path.join(...parts), 'utf8');
}

function plan({ paths }: Studio, chosen: string): Promise<MovePlan> {
  return planMove({ paths, chosen, forbidden: [path.dirname(paths.dataDir)] });
}

function copy(movePlan: MovePlan, extra: { signal?: AbortSignal; afterCopy?: () => void } = {}) {
  return copyLibrary({ plan: movePlan, signal: new AbortController().signal, onProgress: () => {}, ...extra });
}

async function move(app: Studio, chosen: string): Promise<MovePlan> {
  const movePlan = await plan(app, chosen);
  switchDataFolder(app.paths, movePlan, await copy(movePlan));
  return movePlan;
}

test('a move keeps every stored absolute path working and leaves the original until it is deleted', async (t) => {
  const app = studio(t);
  const { dataDir } = app.paths;
  const stored = read(dataDir, 'jobs', 'one', 'manifest.json');

  const { target } = await move(app, app.disk);

  assert.equal(currentDataFolder(dataDir), target);
  assert.equal(read(JSON.parse(stored).path), 'demo bytes');
  assert.equal(read(target, 'jobs', 'one', 'renders', 'video.mp4'), 'video bytes');
  assert.equal(fs.statSync(path.join(target, 'demos', 'one.dem')).ino, fs.statSync(path.join(target, 'library', 'one.dem')).ino);
  assert.equal(fs.existsSync(path.join(target, 'tmp')), false);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  assert.equal(read(original, 'demos', 'one.dem'), 'demo bytes');
  assert.deepEqual(checkDataFolder(app.paths), { missing: null });

  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });
  assert.equal(fs.existsSync(original), false);
  assert.equal(read(dataDir, 'demos', 'one.dem'), 'demo bytes');
  assert.equal(readDataLocation(app.paths.locationFile).original, null);
});

test('a second move repoints the link and deleting the original spares files Studio did not copy', async (t) => {
  const app = studio(t);
  const first = await move(app, app.disk);
  const second = path.join(app.root, 'other');
  write(path.join(first.target, 'jobs', 'one', 'renders', 'video.mp4'), 'video bytes');
  const { target } = await move(app, second);
  write(path.join(first.target, 'notes.txt'), 'mine');

  assert.equal(currentDataFolder(app.paths.dataDir), target);
  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 1 });
  assert.equal(read(first.target, 'notes.txt'), 'mine');
  assert.equal(fs.existsSync(path.join(first.target, 'jobs.db')), false);
  assert.equal(read(app.paths.dataDir, 'jobs.db'), 'database');
});

test('an interrupted or unverified copy leaves the original in use and can be retried', async (t) => {
  const app = studio(t);
  const movePlan = await plan(app, app.disk);
  const aborted = new AbortController();
  aborted.abort(new Error('closed'));
  await assert.rejects(copy(movePlan, { signal: aborted.signal }), /closed/);
  await assert.rejects(copy(movePlan, { afterCopy: () => write(path.join(movePlan.target, 'jobs.db'), 'damaged!') }), /no coincide/);
  await assert.rejects(copy(movePlan, { afterCopy: () => write(path.join(app.paths.dataDir, 'late.json'), '{}') }), /ha cambiado/);

  assert.deepEqual(fs.readdirSync(app.disk), []);
  write(path.join(app.disk, 'holiday.jpg'), 'mine');
  await assert.rejects(copy(movePlan), /ya tiene archivos/);
  assert.equal(read(app.disk, 'holiday.jpg'), 'mine');
  fs.rmSync(path.join(app.disk, 'holiday.jpg'));
  assert.equal(currentDataFolder(app.paths.dataDir), app.paths.dataDir);
  assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
  write(path.join(app.disk, '.cliphub-move-incomplete'), '');
  write(path.join(app.disk, 'demos', 'one.dem'), 'half');
  assert.equal((await move(app, app.disk)).target, app.disk);
  assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
});

test('a crash between removing the old entry and linking the new one rolls back', async (t) => {
  for (const linkedBefore of [false, true]) {
    const app = studio(t);
    const { dataDir, locationFile } = app.paths;
    const previous = linkedBefore ? (await move(app, app.disk)).target : dataDir;
    const original = linkedBefore ? previous : `${dataDir}-original`;
    if (linkedBefore) fs.unlinkSync(dataDir);
    else fs.renameSync(dataDir, original);
    fs.writeFileSync(locationFile, JSON.stringify({ folder: path.join(app.root, 'new'), original, switching: true }));

    assert.deepEqual(checkDataFolder(app.paths), { missing: null });
    assert.equal(currentDataFolder(dataDir), previous);
    assert.equal(read(dataDir, 'jobs.db'), 'database');
  }
});

test('a switch that another program blocks leaves the original folder in place', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const movePlan = await plan(app, app.disk);
  const copied = await copy(movePlan);
  const before = process.cwd();
  process.chdir(app.paths.dataDir);
  try {
    assert.throws(() => switchDataFolder(app.paths, movePlan, copied), { code: /EBUSY|EPERM|EACCES/ });
  } finally {
    process.chdir(before);
  }

  assert.equal(currentDataFolder(app.paths.dataDir), app.paths.dataDir);
  assert.equal(read(app.paths.dataDir, 'jobs.db'), 'database');
  assert.equal(readDataLocation(app.paths.locationFile).folder, null);
});

test('a missing disk is reported and never replaced by an empty library', async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  const unplugged = `${target}-unplugged`;
  fs.renameSync(target, unplugged);

  assert.deepEqual(checkDataFolder(app.paths), { missing: target });
  fs.mkdirSync(target);
  assert.deepEqual(checkDataFolder(app.paths), { missing: target });
  fs.unlinkSync(app.paths.dataDir);
  fs.mkdirSync(app.paths.dataDir);
  assert.deepEqual(checkDataFolder(app.paths), { missing: target });
  assert.throws(() => deleteOriginalCopy(app.paths), /no está disponible/);

  linkDataFolder(app.paths, unplugged);
  assert.deepEqual(checkDataFolder(app.paths), { missing: null });
  const fresh = path.join(app.root, 'fresh');
  startEmptyLibrary(app.paths, fresh);
  assert.deepEqual(checkDataFolder(app.paths), { missing: null });
  assert.equal(currentDataFolder(app.paths.dataDir), fresh);
});

test('a move is refused without space, inside Studio or into a folder with files', async (t) => {
  const app = studio(t);
  const userData = path.dirname(app.paths.dataDir);
  await assert.rejects(planMove({ paths: app.paths, chosen: app.disk, forbidden: [userData], freeBytes: () => 0 }), /espacio libre/);
  await assert.rejects(plan(app, path.join(userData, 'elsewhere')), /dentro de/);
  await assert.rejects(plan(app, '\\\\server\\share'), /red/);
  write(path.join(app.disk, 'holiday.jpg'), 'x');
  write(path.join(app.disk, 'SocialPro Studio', 'photo.jpg'), 'x');
  await assert.rejects(plan(app, app.disk), /ya tiene archivos/);
  fs.rmSync(path.join(app.disk, 'SocialPro Studio'), { recursive: true });
  assert.equal((await plan(app, app.disk)).target, path.join(app.disk, 'SocialPro Studio'));
});
