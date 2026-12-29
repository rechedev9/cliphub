import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import mutableFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isOnlyForThisUser } from './data-folder-access.ts';
import { syncBuiltinESMExports } from 'node:module';
import {
  checkDataFolder, copyLibrary, currentDataFolder, deleteOriginalCopy, linkDataFolder, openOtherLibrary, originalLibrary, planMove,
  readDataLocation, startEmptyLibrary, switchDataFolder, useOriginalCopy, type DataPaths, type MovePlan,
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
  write(path.join(dataDir, 'cliphub-tmp', '.cliphub-temp'), '');
  write(path.join(dataDir, 'cliphub-tmp', 'scratch'), 'temporary');
  fs.mkdirSync(path.join(dataDir, 'library'), { recursive: true });
  fs.linkSync(path.join(dataDir, 'demos', 'one.dem'), path.join(dataDir, 'library', 'one.dem'));
  const disk = path.join(root, 'disk');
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
  await switchDataFolder(app.paths, movePlan, await copy(movePlan));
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
  assert.equal(fs.existsSync(path.join(target, 'cliphub-tmp')), false);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  assert.equal(read(original, 'demos', 'one.dem'), 'demo bytes');
  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });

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
  const halfCopied = path.join(app.root, 'half-copied');
  write(path.join(halfCopied, '.cliphub-move-incomplete'), '');
  write(path.join(halfCopied, 'demos', 'one.dem'), 'half');
  const movePlan = await plan(app, app.disk);
  const aborted = new AbortController();
  aborted.abort(new Error('closed'));
  await assert.rejects(copy(movePlan, { signal: aborted.signal }), /closed/);
  await assert.rejects(copy(movePlan, { afterCopy: () => write(path.join(movePlan.target, 'jobs.db'), 'damaged!') }), /no coincide/);
  await assert.rejects(copy(movePlan, { afterCopy: () => write(path.join(app.paths.dataDir, 'late.json'), '{}') }), /ha cambiado/);

  assert.equal(fs.existsSync(app.disk), false);
  write(path.join(app.disk, 'holiday.jpg'), 'mine');
  await assert.rejects(copy(movePlan), /ya tiene archivos/);
  assert.equal(read(app.disk, 'holiday.jpg'), 'mine');
  fs.rmSync(path.join(app.disk, 'holiday.jpg'));
  assert.equal(currentDataFolder(app.paths.dataDir), app.paths.dataDir);
  assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
  fs.rmdirSync(app.disk);
  fs.renameSync(halfCopied, app.disk);
  assert.equal((await move(app, app.disk)).target, path.join(app.disk, 'SocialPro Studio'));
  assert.equal(read(app.disk, 'demos', 'one.dem'), 'half');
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

    assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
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
    await assert.rejects(switchDataFolder(app.paths, movePlan, copied), (error: Error) => error.message.includes(movePlan.target));
  } finally {
    process.chdir(before);
  }

  assert.equal(currentDataFolder(app.paths.dataDir), app.paths.dataDir);
  assert.equal(read(app.paths.dataDir, 'jobs.db'), 'database');
  assert.equal(readDataLocation(app.paths.locationFile).folder, null);

  const kept = path.join(movePlan.target, 'demos', 'one.dem');
  const untouched = path.join(movePlan.target, 'jobs', 'one', 'renders', 'video.mp4');
  const born = fs.statSync(untouched, { bigint: true }).birthtimeNs;
  fs.writeFileSync(kept, 'demo bytez');
  fs.rmSync(path.join(app.paths.dataDir, 'jobs', 'one', 'manifest.json'));
  write(path.join(movePlan.target, 'photos', 'holiday.jpg'), 'mine');
  await assert.rejects(move(app, app.disk), /no son de Studio, como photos/);
  await assert.rejects(copy(movePlan), /no son de Studio, como photos/);
  assert.equal(read(movePlan.target, 'photos', 'holiday.jpg'), 'mine');
  fs.rmSync(path.join(movePlan.target, 'photos'), { recursive: true });
  assert.equal((await move(app, app.disk)).target, movePlan.target);

  assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
  assert.equal(fs.statSync(untouched, { bigint: true }).birthtimeNs, born);
  assert.equal(fs.existsSync(path.join(movePlan.target, 'jobs', 'one', 'manifest.json')), false);
});

test('a switch waits a few seconds for another program to let go of the folder', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const movePlan = await plan(app, app.disk);
  const copied = await copy(movePlan);
  const before = process.cwd();
  process.chdir(app.paths.dataDir);
  const release = setTimeout(() => process.chdir(before), 700);
  t.after(() => {
    clearTimeout(release);
    process.chdir(before);
  });

  await switchDataFolder(app.paths, movePlan, copied);

  assert.equal(currentDataFolder(app.paths.dataDir), movePlan.target);
});

test('the original copy is deleted only while the library it was copied to is in use', async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  const other = path.join(app.root, 'other-library');
  write(path.join(other, 'jobs.db'), 'another database');

  linkDataFolder(app.paths, other);
  assert.throws(() => deleteOriginalCopy(app.paths), /no es la que se copió/);
  startEmptyLibrary(app.paths, path.join(app.root, 'fresh'));
  assert.throws(() => deleteOriginalCopy(app.paths), /no es la que se copió/);
  linkDataFolder(app.paths, target);
  fs.renameSync(path.join(target, 'jobs.db'), path.join(target, 'jobs.db.old'));
  write(path.join(target, 'jobs.db'), 'started over');
  assert.throws(() => deleteOriginalCopy(app.paths), /no es la que se copió/);
  assert.equal(read(original, 'demos', 'one.dem'), 'demo bytes');

  fs.renameSync(path.join(target, 'jobs.db.old'), path.join(target, 'jobs.db'));
  fs.rmSync(path.join(target, 'demos', 'one.dem'));
  write(path.join(target, 'demos', 'two.dem'), 'a later match');
  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });
  assert.equal(fs.existsSync(original), false);
});

test('a folder Studio cannot open is refused and the link stays', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  const share = `\\\\localhost\\${app.root.slice(0, 1)}$${app.root.slice(2)}`;
  write(path.join(app.root, 'shared', 'jobs.db'), 'on a share');

  assert.throws(() => linkDataFolder(app.paths, path.join(share, 'shared')), /red/);
  assert.throws(() => startEmptyLibrary(app.paths, path.join(share, 'new')), /red/);

  assert.equal(currentDataFolder(app.paths.dataDir), target);
  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
});

test('a link that cannot be opened is reported as missing and can be replaced', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  const broken = '\\\\nohost-cliphub-test\\share\\library';
  fs.unlinkSync(app.paths.dataDir);
  fs.symlinkSync(broken, app.paths.dataDir, 'junction');
  fs.writeFileSync(app.paths.locationFile, JSON.stringify({ folder: broken, original: null, switching: false }));

  assert.deepEqual(checkDataFolder(app.paths), { missing: broken, setAside: null });
  assert.deepEqual(checkDataFolder(app.paths), { missing: broken, setAside: null });
  linkDataFolder(app.paths, target);

  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
  assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
});

test('the original copy can take the place of a missing disk', async (t) => {
  for (const movedTwice of [false, true]) {
    const app = studio(t);
    const first = await move(app, app.disk);
    const { target } = movedTwice ? await move(app, path.join(app.root, 'second')) : first;
    assert.notEqual(originalLibrary(app.paths), null);
    fs.renameSync(target, `${target}-unplugged`);
    assert.deepEqual(checkDataFolder(app.paths), { missing: target, setAside: null });

    useOriginalCopy(app.paths);

    assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
    assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
    assert.equal(currentDataFolder(app.paths.dataDir), movedTwice ? first.target : app.paths.dataDir);
    assert.equal(originalLibrary(app.paths), null);
    assert.equal(read(`${target}-unplugged`, 'demos', 'one.dem'), 'demo bytes');
  }
});

test('a second move that does not finish keeps the first original copy deletable', async (t) => {
  const app = studio(t);
  const { dataDir, locationFile, manifestFile } = app.paths;
  const first = await move(app, app.disk);
  const original = readDataLocation(locationFile).original ?? '';
  fs.unlinkSync(dataDir);
  fs.writeFileSync(`${manifestFile}.next`, '{}');
  fs.writeFileSync(locationFile, JSON.stringify({
    folder: path.join(app.root, 'new'), original: first.target, switching: true, previousOriginal: original,
  }));

  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });

  assert.equal(currentDataFolder(dataDir), first.target);
  assert.equal(readDataLocation(locationFile).original, original);
  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });
  assert.equal(fs.existsSync(original), false);
});

test('the progress total leaves out what is not copied', async (t) => {
  const app = studio(t);
  const before = await plan(app, app.disk);
  write(path.join(app.paths.dataDir, 'cliphub-tmp', 'large'), 'x'.repeat(4096));
  write(path.join(app.paths.dataDir, '.cliphub.lock'), 'lock');
  const movePlan = await plan(app, app.disk);
  assert.equal(movePlan.bytes, before.bytes);
  let last = { doneBytes: 0, totalBytes: 1 };

  await copyLibrary({ plan: movePlan, signal: new AbortController().signal, onProgress: (progress) => { last = progress; } });

  assert.equal(last.doneBytes, last.totalBytes);
});

function link(target: string, at: string): void {
  fs.symlinkSync(target, at, 'junction');
}

test('a tmp folder and a cliphub-tmp without the marker file are the user\'s and move with the library', async (t) => {
  for (const marker of ['absent', 'folder']) {
    const app = studio(t);
    const { dataDir, locationFile } = app.paths;
    fs.rmSync(path.join(dataDir, 'cliphub-tmp'), { recursive: true });
    const before = await plan(app, app.disk);
    write(path.join(dataDir, 'tmp', 'notes.txt'), 'mine');
    write(path.join(dataDir, 'cliphub-tmp', 'clip.mp4'), 'also mine');
    if (marker === 'folder') fs.mkdirSync(path.join(dataDir, 'cliphub-tmp', '.cliphub-temp'));
    assert.equal((await plan(app, app.disk)).bytes, before.bytes + 'mine'.length + 'also mine'.length);

    const { target } = await move(app, app.disk);
    assert.equal(read(target, 'tmp', 'notes.txt'), 'mine');
    assert.equal(read(target, 'cliphub-tmp', 'clip.mp4'), 'also mine');
    const original = readDataLocation(locationFile).original ?? '';
    write(path.join(original, 'cliphub-tmp', '.cliphub-temp', 'later'), '');
    write(path.join(original, 'tmp', 'later.txt'), 'added after the move');

    assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 2 });
    assert.equal(read(original, 'tmp', 'later.txt'), 'added after the move');
    assert.equal(fs.existsSync(path.join(original, 'tmp', 'notes.txt')), false);
    assert.equal(fs.existsSync(path.join(original, 'cliphub-tmp', 'clip.mp4')), false);
    assert.equal(read(dataDir, 'tmp', 'notes.txt'), 'mine');
    assert.equal(read(dataDir, 'cliphub-tmp', 'clip.mp4'), 'also mine');
  }
});

test('a marker that appears after the move does not take files Studio never skipped', async (t) => {
  const app = studio(t);
  fs.rmSync(path.join(app.paths.dataDir, 'cliphub-tmp', '.cliphub-temp'));
  await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  write(path.join(original, 'cliphub-tmp', '.cliphub-temp'), '');
  write(path.join(original, 'cliphub-tmp', 'later.txt'), 'added after the move');

  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 2 });
  assert.equal(read(original, 'cliphub-tmp', 'later.txt'), 'added after the move');
});

test('a cliphub-tmp that is a link refuses the move and what it points to stays', async (t) => {
  const app = studio(t);
  const { dataDir } = app.paths;
  const elsewhere = path.join(app.root, 'elsewhere');
  write(path.join(elsewhere, '.cliphub-temp'), '');
  write(path.join(elsewhere, 'theirs.txt'), 'mine');
  fs.rmSync(path.join(dataDir, 'cliphub-tmp'), { recursive: true });
  link(elsewhere, path.join(dataDir, 'cliphub-tmp'));

  await assert.rejects(move(app, app.disk), /es un enlace/);

  assert.equal(currentDataFolder(dataDir), dataDir);
  assert.equal(fs.existsSync(app.disk), false);
  assert.equal(read(elsewhere, 'theirs.txt'), 'mine');
});

test('deleting the original does not follow a link inside the temporary folder of Studio', async (t) => {
  const app = studio(t);
  const elsewhere = path.join(app.root, 'elsewhere');
  write(path.join(elsewhere, 'theirs.txt'), 'mine');
  link(elsewhere, path.join(app.paths.dataDir, 'cliphub-tmp', 'linked'));
  await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';

  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });

  assert.equal(fs.existsSync(original), false);
  assert.equal(read(elsewhere, 'theirs.txt'), 'mine');
});

test('clearing a partial copy does not follow a link in it', async (t) => {
  const app = studio(t);
  const elsewhere = path.join(app.root, 'elsewhere');
  write(path.join(elsewhere, 'theirs.txt'), 'mine');
  const movePlan = await plan(app, app.disk);
  write(path.join(movePlan.target, '.cliphub-move-incomplete'), '');
  const { dev, ino } = fs.statSync(movePlan.target, { bigint: true });
  write(movePlan.copyRecord, JSON.stringify(`${dev}:${ino}`));
  link(elsewhere, path.join(movePlan.target, 'extra'));
  await assert.rejects(copy(movePlan), /no son de Studio, como extra/);
  fs.unlinkSync(path.join(movePlan.target, 'extra'));
  await assert.rejects(copy(movePlan, { afterCopy: () => {
    link(elsewhere, path.join(movePlan.target, 'later'));
    write(path.join(app.paths.dataDir, 'late.json'), '{}');
  } }), /ha cambiado/);

  assert.equal(read(elsewhere, 'theirs.txt'), 'mine');
});

test('a missing disk is reported and never replaced by an empty library', async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  const unplugged = `${target}-unplugged`;
  fs.renameSync(target, unplugged);

  assert.deepEqual(checkDataFolder(app.paths), { missing: target, setAside: null });
  fs.mkdirSync(target);
  assert.deepEqual(checkDataFolder(app.paths), { missing: target, setAside: null });
  fs.unlinkSync(app.paths.dataDir);
  fs.mkdirSync(app.paths.dataDir);
  assert.deepEqual(checkDataFolder(app.paths), { missing: target, setAside: null });
  assert.throws(() => deleteOriginalCopy(app.paths), /no está disponible/);

  linkDataFolder(app.paths, unplugged);
  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
  const fresh = path.join(app.root, 'fresh');
  startEmptyLibrary(app.paths, fresh);
  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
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

test('files found in place of the lost link are set aside and the moved library comes back', async (t) => {
  const app = studio(t);
  const { dataDir } = app.paths;
  const { target } = await move(app, app.disk);
  fs.unlinkSync(dataDir);
  write(path.join(dataDir, 'voice-plugin', 'take.wav'), 'recorded before the start');
  fs.renameSync(target, `${target}-unplugged`);
  assert.deepEqual(checkDataFolder(app.paths), { missing: target, setAside: null });
  assert.equal(read(dataDir, 'voice-plugin', 'take.wav'), 'recorded before the start');
  fs.renameSync(`${target}-unplugged`, target);

  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: `${dataDir}-apartada` });

  assert.equal(currentDataFolder(dataDir), target);
  assert.equal(read(`${dataDir}-apartada`, 'voice-plugin', 'take.wav'), 'recorded before the start');
});

test('an original copy whose deletion stopped halfway is not offered as a library', async (t) => {
  const app = studio(t);
  await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  const demo = path.join(original, 'demos', 'one.dem');
  const unlink = fs.unlinkSync;
  t.mock.method(mutableFs, 'unlinkSync', (file: fs.PathLike) => {
    if (file === demo) throw Object.assign(new Error('open elsewhere'), { code: 'EBUSY' });
    unlink(file);
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => deleteOriginalCopy(app.paths), /open elsewhere/);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }

  assert.equal(originalLibrary(app.paths), null);
  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });
});

test('an original library that was used again after the move is not deleted', async (t) => {
  const app = studio(t);
  await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  write(path.join(original, 'jobs.db'), 'database with a new match');

  assert.throws(() => deleteOriginalCopy(app.paths), /ha cambiado desde que se copió/);
  assert.equal(read(original, 'demos', 'one.dem'), 'demo bytes');
});

test('an original library whose new matches are only in the database log is not deleted', async (t) => {
  const app = studio(t);
  write(path.join(app.paths.dataDir, 'jobs.db-wal'), 'log');
  await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  write(path.join(original, 'jobs.db-wal'), 'log with a new match');

  assert.throws(() => deleteOriginalCopy(app.paths), /ha cambiado desde que se copió/);
  assert.equal(read(original, 'jobs.db'), 'database');
});

test('going back to the original copy that cannot be recorded changes nothing, and it can no longer be deleted as a copy', async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  const original = readDataLocation(app.paths.locationFile).original ?? '';
  const inTheWay = `${app.paths.locationFile}.tmp`;
  fs.mkdirSync(inTheWay);

  assert.throws(() => useOriginalCopy(app.paths));

  fs.rmdirSync(inTheWay);
  assert.equal(currentDataFolder(app.paths.dataDir), target);
  assert.equal(read(original, 'jobs.db'), 'database');
  assert.throws(() => deleteOriginalCopy(app.paths), /no es la que se copió/);
});

test('a library kept in the profile can be opened after the other one moved again', async (t) => {
  const app = studio(t);
  const other = path.join(app.root, 'other-library');
  write(path.join(other, 'jobs.db'), 'another database');
  await openOtherLibrary(app.paths, other);
  const kept = readDataLocation(app.paths.locationFile).original ?? '';
  await move(app, app.disk);

  await openOtherLibrary(app.paths, kept);

  assert.equal(currentDataFolder(app.paths.dataDir), app.paths.dataDir);
  assert.equal(read(app.paths.dataDir, 'demos', 'one.dem'), 'demo bytes');
  assert.equal(readDataLocation(app.paths.locationFile).original, other);
  assert.equal(read(app.disk, 'jobs.db'), 'another database');
});

test('a failed copy into a new folder says why and leaves nothing behind', async (t) => {
  const app = studio(t);
  const target = path.join(app.disk, 'new');
  const movePlan = await plan(app, target);

  await assert.rejects(copy(movePlan, { afterCopy: () => write(path.join(app.paths.dataDir, 'late.json'), '{}') }), /ha cambiado/);

  assert.equal(fs.existsSync(target), false);
});

test('a move that is done is not reported as failed when its record cannot be written', async (t) => {
  const app = studio(t);
  const movePlan = await plan(app, app.disk);
  const copied = await copy(movePlan);
  fs.mkdirSync(path.join(app.paths.manifestFile, 'in-the-way'), { recursive: true });

  assert.notEqual(await switchDataFolder(app.paths, movePlan, copied), null);

  assert.equal(currentDataFolder(app.paths.dataDir), movePlan.target);
  fs.rmSync(app.paths.manifestFile, { recursive: true });
  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });
});

test('a move whose record is pending asks for its disk instead of going back to the old library', async (t) => {
  const app = studio(t);
  const movePlan = await plan(app, app.disk);
  fs.mkdirSync(path.join(app.paths.manifestFile, 'in-the-way'), { recursive: true });
  assert.notEqual(await switchDataFolder(app.paths, movePlan, await copy(movePlan)), null);
  fs.rmSync(app.paths.manifestFile, { recursive: true });
  fs.renameSync(movePlan.target, `${movePlan.target}-unplugged`);

  assert.deepEqual(checkDataFolder(app.paths), { missing: movePlan.target, setAside: null });

  fs.renameSync(`${movePlan.target}-unplugged`, movePlan.target);
  assert.deepEqual(checkDataFolder(app.paths), { missing: null, setAside: null });
  assert.deepEqual(deleteOriginalCopy(app.paths), { leftFiles: 0 });
});

test('a program with a file open in place of the lost link is not reported as a missing disk', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const { target } = await move(app, app.disk);
  fs.unlinkSync(app.paths.dataDir);
  const take = path.join(app.paths.dataDir, 'voice-plugin', 'take.wav');
  write(take, '');
  const recording = fs.openSync(take, 'w');
  try {
    assert.throws(() => checkDataFolder(app.paths), /Otro programa tiene abierto/);
  } finally {
    fs.closeSync(recording);
  }
  assert.equal(checkDataFolder(app.paths).missing, null);
  assert.equal(currentDataFolder(app.paths.dataDir), target);
});

test('a folder whose access Studio cannot change gets the library in a folder of its own', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const identity = spawnSync('C:\\Windows\\System32\\whoami.exe', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' }).stdout;
  const user = /S-1-[0-9-]+/.exec(identity)?.[0] ?? '';
  const ownerRights = '*S-1-3-4:M';
  const prepared = path.join(app.disk, 'SocialPro Studio');
  fs.mkdirSync(prepared, { recursive: true });
  const before = fs.statSync(prepared, { bigint: true }).ino;
  assert.equal(spawnSync('icacls', [app.disk, '/inheritance:r', '/grant:r', `*${user}:(OI)(CI)M`, '/grant', ownerRights]).status, 0);

  const { target, restricted } = await move(app, app.disk);

  assert.equal(target, prepared);
  assert.notEqual(fs.statSync(prepared, { bigint: true }).ino, before);
  assert.equal(restricted, true);
  assert.equal(read(app.paths.dataDir, 'jobs.db'), 'database');
});

test('access counts as limited only when it was really stored', () => {
  const user = '(A;OICI;FA;;;S-1-5-21-1-2-3-1001)';
  assert.equal(isOnlyForThisUser(`D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)${user}`), true);
  assert.equal(isOnlyForThisUser(`D:AI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)${user}`), false);
  assert.equal(isOnlyForThisUser(`D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;;FA;;;WD)${user}`), false);
  assert.equal(isOnlyForThisUser('D:(A;;FA;;;WD)'), false);
  assert.equal(isOnlyForThisUser(''), false);
});

test('the moved library is readable only by this user, the system and administrators', { skip: process.platform !== 'win32' }, async (t) => {
  const app = studio(t);
  const everyone = '*S-1-1-0:(OI)(CI)F';
  fs.mkdirSync(app.disk);
  assert.equal(spawnSync('icacls', [app.disk, '/grant', everyone]).status, 0);
  const sharedWithEveryone = (file: string): boolean => {
    const saved = path.join(app.root, 'acl.txt');
    assert.equal(spawnSync('icacls', [file, '/save', saved]).status, 0);
    return fs.readFileSync(saved, 'utf16le').includes(';;;WD)');
  };
  write(path.join(app.disk, 'probe'), '');
  assert.equal(sharedWithEveryone(path.join(app.disk, 'probe')), true);
  fs.rmSync(path.join(app.disk, 'probe'));

  const { target, restricted } = await move(app, app.disk);

  assert.equal(restricted, true);
  assert.equal(sharedWithEveryone(target), false);
  assert.equal(sharedWithEveryone(path.join(target, 'jobs.db')), false);
});
