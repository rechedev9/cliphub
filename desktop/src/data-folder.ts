import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { canRestrictIn, restrictToThisUser } from './data-folder-access.ts';
import { PRODUCT_NAME } from './product-name.ts';

const PARTIAL_MARKER = '.cliphub-move-incomplete';
const DATABASE_FILE = 'jobs.db';
const DATABASE_LOG = 'jobs.db-wal';
export const NEW_FOLDER_NAME = PRODUCT_NAME;
const LIBRARY_ID_FILE = '.cliphub-library-id';
const UNCOPIED_ROOT_ENTRIES = ['.cliphub.lock', LIBRARY_ID_FILE];
const STUDIO_TEMP_FOLDER = 'cliphub-tmp';
const STUDIO_TEMP_MARKER = '.cliphub-temp';
const BLOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const BLOCKED_RETRIES = 20;
const BLOCKED_RETRY_MS = 250;
const CHUNK_BYTES = 4 * 1024 * 1024;
const FREE_SPACE_MARGIN_BYTES = 1024 ** 3;

export interface DataPaths {
  dataDir: string;
  locationFile: string;
  manifestFile: string;
}

export interface DataLocation {
  folder: string | null;
  original: string | null;
  switching: boolean;
  previousOriginal?: string | null;
}

interface CopiedLibrary {
  id: string;
  database: string;
}

export interface LibraryCopy {
  files: CopiedFile[];
  studioTemp: boolean;
}

interface Manifest extends LibraryCopy {
  library: CopiedLibrary;
}

export interface CopiedFile {
  file: string;
  size: number;
  mtimeMs: number;
}

export interface MovePlan {
  source: string;
  target: string;
  bytes: number;
  freeBytes: number;
  restricted: boolean;
  copyRecord: string;
}

export interface DataFolderCheck {
  missing: string | null;
  setAside: string | null;
}

export interface MoveProgress {
  phase: 'copy' | 'verify';
  doneBytes: number;
  totalBytes: number;
}

export interface PlanOptions {
  paths: DataPaths;
  chosen: string;
  forbidden: readonly string[];
  freeBytes?: (folder: string) => number;
}

export interface CopyOptions {
  plan: MovePlan;
  signal: AbortSignal;
  onProgress: (progress: MoveProgress) => void;
  afterCopy?: () => void;
}

export interface DeletedOriginal {
  leftFiles: number;
}

export function dataFolderPaths(userData: string, dataDir: string): DataPaths {
  return { dataDir, locationFile: path.join(userData, 'data-location.json'), manifestFile: path.join(userData, 'data-move-manifest.json') };
}

export function readDataLocation(locationFile: string): DataLocation {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(locationFile, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return noLocation();
    return {
      folder: textOrNull(Reflect.get(parsed, 'folder')),
      original: textOrNull(Reflect.get(parsed, 'original')),
      switching: Reflect.get(parsed, 'switching') === true,
      previousOriginal: textOrNull(Reflect.get(parsed, 'previousOriginal')),
    };
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return noLocation();
    throw new Error(`No se ha podido leer ${locationFile}: ${String(error)}`);
  }
}

export function currentDataFolder(dataDir: string): string {
  return isLink(dataDir) ? linkTarget(dataDir) ?? dataDir : dataDir;
}

export function checkDataFolder(paths: DataPaths): DataFolderCheck {
  recoverInterruptedSwitch(paths);
  const location = readDataLocation(paths.locationFile);
  if (isLink(paths.dataDir)) {
    if (fs.existsSync(path.join(paths.dataDir, DATABASE_FILE))) fs.rmSync(path.join(paths.dataDir, PARTIAL_MARKER), { force: true });
    if (hasLibrary(paths.dataDir)) return { missing: null, setAside: null };
    return { missing: linkTarget(paths.dataDir) ?? location.folder ?? paths.dataDir, setAside: null };
  }
  if (location.folder === null) return { missing: null, setAside: null };
  if (!hasLibrary(paths.dataDir)) {
    try {
      return { missing: null, setAside: linkDataFolder(paths, location.folder) };
    } catch (error) {
      if (BLOCKED_CODES.has(errorCode(error) ?? '') && hasLibrary(location.folder)) {
        throw new Error(`Otro programa tiene abierto algo en ${paths.dataDir}. Ciérralo y vuelve a abrir Studio.`, { cause: error });
      }
      return { missing: location.folder, setAside: null };
    }
  }
  writeLocation(paths, { ...location, folder: null });
  return { missing: null, setAside: null };
}

export function libraryFolderIn(chosen: string): string | null {
  return [chosen, path.join(chosen, NEW_FOLDER_NAME)].find(hasLibrary) ?? null;
}

export function linkDataFolder(paths: DataPaths, target: string): string | null {
  assertUsableFolder(paths, target);
  if (!hasLibrary(target)) throw new Error(`${target} no contiene una biblioteca de Studio.`);
  const previous = isLink(paths.dataDir) ? linkTarget(paths.dataDir) : null;
  const setAside = clearDataEntry(paths.dataDir);
  fs.mkdirSync(path.dirname(paths.dataDir), { recursive: true });
  try {
    fs.symlinkSync(target, paths.dataDir, 'junction');
    if (!hasLibrary(paths.dataDir)) throw new Error(`Studio no puede abrir la biblioteca de ${target}. Elige un disco de este PC.`);
    const { original } = readDataLocation(paths.locationFile);
    const isOriginal = original !== null && fs.existsSync(original) && sameFolder(original, target);
    writeLocation(paths, { folder: target, original: isOriginal ? null : original, switching: false });
    return setAside;
  } catch (error) {
    removeDataEntry(paths.dataDir);
    if (previous !== null) fs.symlinkSync(previous, paths.dataDir, 'junction');
    if (setAside !== null) fs.renameSync(setAside, paths.dataDir);
    throw error;
  }
}

export async function openOtherLibrary(paths: DataPaths, target: string): Promise<void> {
  if (isLink(paths.dataDir)) {
    if (isKeptLibrary(paths, target)) takeKeptLibrary(paths, target);
    else linkDataFolder(paths, target);
    return;
  }
  assertUsableFolder(paths, target);
  if (!hasLibrary(target)) throw new Error(`${target} no contiene una biblioteca de Studio.`);
  const kept = folderAfterOpeningAnother(paths);
  const previousOriginal = readDataLocation(paths.locationFile).original;
  fs.rmSync(paths.manifestFile, { force: true });
  writeLocation(paths, { folder: target, original: kept, switching: true, previousOriginal });
  try {
    await retryWhileBlocked(() => fs.renameSync(paths.dataDir, kept));
    linkDataFolder(paths, target);
  } catch (error) {
    rollBackSwitch(paths, readDataLocation(paths.locationFile));
    throw error;
  }
}

export function folderAfterOpeningAnother(paths: DataPaths): string {
  return isLink(paths.dataDir) ? currentDataFolder(paths.dataDir) : unusedSibling(paths.dataDir, 'original');
}

export function newLibraryFolder(chosen: string): string {
  return fs.existsSync(chosen) ? path.join(chosen, NEW_FOLDER_NAME) : chosen;
}

export function canRestrictLibrary(target: string): boolean {
  return canRestrictIn(nearestExisting(path.resolve(target)));
}

export function startEmptyLibrary(paths: DataPaths, target: string): string | null {
  assertUsableFolder(paths, target);
  if (!isAbsentOrEmpty(target)) throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  const restricted = canRestrictLibrary(target);
  createOwnFolder(target);
  if (restricted) restrictToThisUser(target);
  fs.writeFileSync(path.join(target, DATABASE_FILE), '', { flag: 'wx' });
  return linkDataFolder(paths, target);
}

export function originalLibrary(paths: DataPaths): string | null {
  const { original } = readDataLocation(paths.locationFile);
  return original !== null && hasLibrary(original) ? original : null;
}

export function useOriginalCopy(paths: DataPaths): string | null {
  const original = originalLibrary(paths);
  if (original === null) throw new Error('No queda ninguna copia original.');
  if (isKeptLibrary(paths, original)) return takeKeptLibrary(paths, original);
  fs.rmSync(paths.manifestFile, { force: true });
  return linkDataFolder(paths, original);
}

export function isKeptLibrary(paths: DataPaths, folder: string): boolean {
  return path.relative(path.dirname(paths.dataDir), path.dirname(folder)) === ''
    && path.basename(folder).startsWith(`${path.basename(paths.dataDir)}-original`) && hasLibrary(folder);
}

function takeKeptLibrary(paths: DataPaths, kept: string): string | null {
  fs.rmSync(paths.manifestFile, { force: true });
  const { original } = readDataLocation(paths.locationFile);
  const previous = isLink(paths.dataDir) ? linkTarget(paths.dataDir) : null;
  const setAside = clearDataEntry(paths.dataDir);
  try {
    fs.renameSync(kept, paths.dataDir);
    const other = original !== null && path.relative(original, kept) !== '' ? original : null;
    writeLocation(paths, { folder: null, original: other, switching: false });
    return setAside;
  } catch (error) {
    if (!fs.existsSync(kept)) fs.renameSync(paths.dataDir, kept);
    if (previous !== null) fs.symlinkSync(previous, paths.dataDir, 'junction');
    if (setAside !== null) fs.renameSync(setAside, paths.dataDir);
    throw error;
  }
}

export function assertUsableFolder(paths: DataPaths, folder: string): void {
  assertLocalFolder(folder);
  const existing = nearestExisting(path.resolve(folder));
  assertWritable(existing);
  assertLinkable(paths, existing);
}

export async function folderBytes(folder: string, skippedRootEntries: ReadonlySet<string> = new Set()): Promise<number> {
  const seen = new Set<string>();
  let total = 0;
  const pending = [folder];
  for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    for (const entry of await fs.promises.readdir(dir, { withFileTypes: true }).catch(ignoreMissing)) {
      if (dir === folder && skippedRootEntries.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) pending.push(full);
      if (!entry.isFile()) continue;
      const info = await fs.promises.lstat(full, { bigint: true }).catch(ignoreVanished);
      if (info === null || seen.has(`${info.dev}:${info.ino}`)) continue;
      seen.add(`${info.dev}:${info.ino}`);
      total += Number(info.size);
    }
  }
  return total;
}

export async function planMove(options: PlanOptions): Promise<MovePlan> {
  const { paths } = options;
  assertLocalFolder(options.chosen);
  const chosen = path.resolve(options.chosen);
  const source = currentDataFolder(paths.dataDir);
  const copyRecord = `${paths.manifestFile}.copy`;
  const target = isOwnPartialCopy(chosen, copyRecord) ? chosen : newLibraryFolder(chosen);
  for (const folder of [source, paths.dataDir, ...options.forbidden]) {
    if (isWithin(folder, target)) throw new Error(`La carpeta no puede estar dentro de ${folder}.`);
  }
  if (isWithin(target, source)) throw new Error('La carpeta nueva no puede contener la actual.');
  if (!isAbsentOrEmpty(target) && !isOwnPartialCopy(target, copyRecord)) {
    throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  }
  assertUsableFolder(paths, target);
  assertOnlyCopiedFiles(target, listLibrary(source));
  const restricted = canRestrictLibrary(target);
  const skipped = skippedRootEntries(source);
  const bytes = await folderBytes(source, skipped);
  const freeBytes = (options.freeBytes ?? diskFreeBytes)(nearestExisting(target));
  const alreadyThere = isPartialCopy(target) ? await folderBytes(target, skipped) : 0;
  const neededBytes = Math.max(bytes - alreadyThere, 0) + FREE_SPACE_MARGIN_BYTES;
  if (freeBytes < neededBytes) {
    throw new Error(`No hay espacio libre suficiente: hacen falta ${formatBytes(neededBytes)} y quedan ${formatBytes(freeBytes)}.`);
  }
  return { source, target, bytes, freeBytes, restricted, copyRecord };
}

export async function copyLibrary(options: CopyOptions): Promise<LibraryCopy> {
  const { source, target, bytes } = options.plan;
  const created = !fs.existsSync(target);
  const library = listLibrary(source);
  if (isOwnPartialCopy(target, options.plan.copyRecord)) {
    assertOnlyCopiedFiles(target, library);
  } else {
    if (!isAbsentOrEmpty(target)) throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
    createOwnFolder(target);
    writeJson(options.plan.copyRecord, fileIdentity(target));
  }
  if (options.plan.restricted) restrictToThisUser(target);
  const known = knownCopies(target, library);
  writeJson(path.join(target, PARTIAL_MARKER), [...known]);
  try {
    return await copyAndVerify(options, { source, target, library, known, totalBytes: bytes * 2 });
  } catch (error) {
    removeCopies(target, known, new Set());
    fs.rmSync(path.join(target, PARTIAL_MARKER), { force: true });
    if (created && isAbsentOrEmpty(target)) fs.rmdirSync(target);
    throw error;
  }
}

export async function switchDataFolder(paths: DataPaths, plan: MovePlan, copied: LibraryCopy): Promise<string | null> {
  const wasLink = isLink(paths.dataDir);
  const original = wasLink ? plan.source : unusedSibling(paths.dataDir, 'original');
  const previousOriginal = readDataLocation(paths.locationFile).original;
  const manifest: Manifest = { library: stampLibrary(plan.target), ...copied };
  writeJson(nextManifestFile(paths), manifest);
  writeLocation(paths, { folder: plan.target, original, switching: true, previousOriginal });
  try {
    if (wasLink) fs.unlinkSync(paths.dataDir);
    else await retryWhileBlocked(() => fs.renameSync(paths.dataDir, original));
    fs.symlinkSync(plan.target, paths.dataDir, 'junction');
    fs.statSync(path.join(paths.dataDir, DATABASE_FILE));
    fs.rmSync(path.join(plan.target, PARTIAL_MARKER), { force: true });
  } catch (error) {
    rollBackSwitch(paths, readDataLocation(paths.locationFile));
    throw new Error(
      `No se ha podido cambiar a la carpeta nueva (${errorCode(error) ?? String(error)}): puede que otro programa tenga abierto algo de la carpeta de datos. `
      + `La copia verificada se conserva en ${plan.target}. Cierra ese programa y vuelve a elegir esa carpeta: Studio la comprueba y la reutiliza.`,
      { cause: error },
    );
  }
  try {
    await retryWhileBlocked(() => fs.renameSync(nextManifestFile(paths), paths.manifestFile));
    await retryWhileBlocked(() => writeLocation(paths, { folder: plan.target, original, switching: false }));
    return null;
  } catch (error) {
    return String(error);
  }
}

export function deleteOriginalCopy(paths: DataPaths): DeletedOriginal {
  const location = readDataLocation(paths.locationFile);
  const original = location.original;
  if (original === null) throw new Error('No queda ninguna copia original.');
  if (checkDataFolder(paths).missing !== null || !hasLibrary(paths.dataDir)) {
    throw new Error('La carpeta actual no está disponible; no se borra la copia original.');
  }
  if (fs.existsSync(original)) {
    if (isLink(original) || sameFolder(original, paths.dataDir) || isWithin(original, currentDataFolder(paths.dataDir))) {
      throw new Error('La copia original coincide con la carpeta actual; no se borra.');
    }
    const manifest = fs.existsSync(paths.manifestFile) ? readManifest(paths.manifestFile) : null;
    if (manifest === null || !isCopiedLibrary(paths.dataDir, manifest.library)) {
      throw new Error(`La biblioteca en uso no es la que se copió desde ${original}; no se borra, porque puede ser la única copia.`);
    }
    if (hasUncopiedChanges(original, manifest)) throw new Error(`La biblioteca de ${original} ha cambiado desde que se copió; no se borra.`);
    for (const copied of manifest.files.filter(({ file }) => file === DATABASE_FILE)) removeIfUnchanged(original, copied);
    if (hasLibrary(original)) throw new Error(`La biblioteca de ${original} ha cambiado desde que se copió; no se borra.`);
    for (const copied of manifest.files) removeIfUnchanged(original, copied);
    for (const name of UNCOPIED_ROOT_ENTRIES) removeTree(path.join(original, name));
    if (manifest.studioTemp && isStudioTemp(original)) removeTree(path.join(original, STUDIO_TEMP_FOLDER));
  }
  const leftFiles = removeEmptyFolders(original);
  writeLocation(paths, { ...location, original: null });
  fs.rmSync(paths.manifestFile, { force: true });
  return { leftFiles };
}

export function formatBytes(bytes: number): string {
  const gigabytes = bytes / 1024 ** 3;
  if (gigabytes >= 1) return `${gigabytes.toFixed(1).replace('.', ',')} GB`;
  return `${Math.ceil(bytes / 1024 ** 2)} MB`;
}

interface Library {
  entries: CopyEntry[];
  folders: string[];
  studioTemp: boolean;
}

interface CopyRun {
  source: string;
  target: string;
  library: Library;
  known: ReadonlySet<string>;
  totalBytes: number;
}

interface CopyEntry {
  file: string;
  size: number;
  mtime: Date;
  mtimeMs: number;
  identity: string;
}

async function copyAndVerify(options: CopyOptions, run: CopyRun): Promise<LibraryCopy> {
  const { entries, folders, studioTemp } = run.library;
  const first = new Map<string, string>();
  const digests = new Map<string, string>();
  let doneBytes = 0;
  const advance = (phase: MoveProgress['phase'], bytes: number): void => {
    doneBytes += bytes;
    options.onProgress({ phase, doneBytes, totalBytes: run.totalBytes });
  };
  removeCopies(run.target, run.known, libraryNames(run.library));
  for (const folder of folders) fs.mkdirSync(path.join(run.target, folder), { recursive: true });
  for (const entry of entries) {
    options.signal.throwIfAborted();
    const from = path.join(run.source, entry.file);
    const destination = path.join(run.target, entry.file);
    const linked = first.get(entry.identity);
    if (linked !== undefined) {
      const existing = path.join(run.target, linked);
      if (fs.existsSync(destination) && sameFolder(existing, destination)) continue;
      fs.rmSync(destination, { force: true });
      if (tryHardLink(existing, destination)) continue;
    }
    if (await isSameContent({ from, to: destination, size: entry.size, signal: options.signal })) {
      advance('copy', entry.size);
      advance('verify', entry.size);
    } else {
      fs.rmSync(destination, { force: true });
      digests.set(entry.file, await copyFile({ from, to: destination, signal: options.signal, onBytes: (bytes) => advance('copy', bytes) }));
    }
    await fs.promises.utimes(destination, entry.mtime, entry.mtime);
    first.set(entry.identity, entry.file);
  }
  options.afterCopy?.();
  for (const [file, digest] of digests) {
    options.signal.throwIfAborted();
    const copied = await hashFile(path.join(run.target, file), options.signal, (bytes) => advance('verify', bytes));
    if (copied !== digest) throw new Error(`La copia de ${file} no coincide con el original.`);
  }
  assertUnchanged(run.source, entries);
  for (const folder of [...folders].reverse()) {
    const info = fs.statSync(path.join(run.source, folder));
    fs.utimesSync(path.join(run.target, folder), info.atime, info.mtime);
  }
  return { files: entries.map(({ file, size, mtimeMs }) => ({ file, size, mtimeMs })), studioTemp };
}

function isStudioTemp(library: string): boolean {
  const folder = path.join(library, STUDIO_TEMP_FOLDER);
  if (fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) return false;
  return fs.lstatSync(path.join(folder, STUDIO_TEMP_MARKER), { throwIfNoEntry: false })?.isFile() === true;
}

function skippedRootEntries(library: string): ReadonlySet<string> {
  return new Set([...UNCOPIED_ROOT_ENTRIES, PARTIAL_MARKER, ...(isStudioTemp(library) ? [STUDIO_TEMP_FOLDER] : [])]);
}

function listLibrary(source: string): Library {
  const skipped = skippedRootEntries(source);
  const entries: CopyEntry[] = [];
  const folders: string[] = [];
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(source, relative), { withFileTypes: true })) {
      if (relative === '' && skipped.has(entry.name)) continue;
      const file = path.join(relative, entry.name);
      if (entry.isDirectory()) {
        folders.push(file);
        walk(file);
      } else if (entry.isFile()) {
        const info = fs.lstatSync(path.join(source, file), { bigint: true });
        entries.push({
          file, size: Number(info.size), mtime: info.mtime, mtimeMs: Number(info.mtimeMs),
          identity: `${info.dev}:${info.ino}`,
        });
      } else {
        throw new Error(`${path.join(source, file)} es un enlace a otra carpeta y no se puede mover.`);
      }
    }
  };
  walk('');
  return { entries, folders, studioTemp: skipped.has(STUDIO_TEMP_FOLDER) };
}

interface SameContentOptions {
  from: string;
  to: string;
  size: number;
  signal: AbortSignal;
}

async function isSameContent({ from, to, size, signal }: SameContentOptions): Promise<boolean> {
  const info = fs.statSync(to, { throwIfNoEntry: false });
  if (info === undefined || info.size !== size) return false;
  const ignore = (): void => {};
  return await hashFile(from, signal, ignore) === await hashFile(to, signal, ignore);
}

function libraryNames({ entries, folders }: Library): Set<string> {
  return new Set([...entries.map((entry) => entry.file), ...folders]);
}

function knownCopies(target: string, library: Library): Set<string> {
  const known = libraryNames(library).add(LIBRARY_ID_FILE);
  if (!isPartialCopy(target)) return known;
  try {
    const recorded: unknown = JSON.parse(fs.readFileSync(path.join(target, PARTIAL_MARKER), 'utf8'));
    if (Array.isArray(recorded)) for (const name of recorded) if (typeof name === 'string') known.add(path.normalize(name));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return known;
}

function assertOnlyCopiedFiles(target: string, library: Library): void {
  if (!isPartialCopy(target)) return;
  const known = knownCopies(target, library);
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(target, relative), { withFileTypes: true })) {
      const file = path.join(relative, entry.name);
      if (file === PARTIAL_MARKER || file === `${PARTIAL_MARKER}.tmp`) continue;
      if (!known.has(file) || (!entry.isFile() && !entry.isDirectory())) {
        throw new Error(`En ${target} hay archivos que no son de Studio, como ${file}. Muévelos a otra carpeta y vuelve a elegirla.`);
      }
      if (entry.isDirectory()) walk(file);
    }
  };
  walk('');
}

function removeCopies(target: string, known: ReadonlySet<string>, keep: ReadonlySet<string>): void {
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(target, relative), { withFileTypes: true })) {
      const file = path.join(relative, entry.name);
      if (!known.has(file)) continue;
      const full = path.join(target, file);
      if (entry.isDirectory()) {
        walk(file);
        if (!keep.has(file) && isAbsentOrEmpty(full)) fs.rmdirSync(full);
      } else if (entry.isFile() && !keep.has(file)) {
        fs.unlinkSync(full);
      }
    }
  };
  walk('');
}

interface CopyFileOptions {
  from: string;
  to: string;
  signal: AbortSignal;
  onBytes: (bytes: number) => void;
}

async function copyFile(options: CopyFileOptions): Promise<string> {
  const output = await fs.promises.open(options.to, 'wx');
  try {
    const digest = await hashFile(options.from, options.signal, options.onBytes, async (chunk) => {
      await output.writeFile(chunk);
    });
    await output.sync();
    return digest;
  } finally {
    await output.close();
  }
}

async function hashFile(
  file: string,
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
  write?: (chunk: Buffer) => Promise<void>,
): Promise<string> {
  const hash = createHash('sha256');
  const input = await fs.promises.open(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
    for (;;) {
      signal.throwIfAborted();
      const { bytesRead } = await input.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) return hash.digest('hex');
      const chunk = buffer.subarray(0, bytesRead);
      hash.update(chunk);
      await write?.(chunk);
      onBytes(bytesRead);
    }
  } finally {
    await input.close();
  }
}

function tryHardLink(existing: string, link: string): boolean {
  try {
    fs.linkSync(existing, link);
    return true;
  } catch {
    return false;
  }
}

function assertUnchanged(source: string, entries: readonly CopyEntry[]): void {
  const now = listLibrary(source).entries;
  const before = new Map(entries.map((entry) => [entry.file, entry]));
  const changed = now.find((entry) => {
    const known = before.get(entry.file);
    return known === undefined || known.size !== entry.size || known.mtimeMs !== entry.mtimeMs;
  });
  if (changed !== undefined || now.length !== entries.length) {
    throw new Error('La biblioteca ha cambiado mientras se copiaba. Vuelve a intentarlo.');
  }
}

function recoverInterruptedSwitch(paths: DataPaths): void {
  const location = readDataLocation(paths.locationFile);
  if (!location.switching) return;
  const switched = isLink(paths.dataDir) && location.folder !== null
    && linkTarget(paths.dataDir) === path.resolve(location.folder);
  if (!switched) {
    rollBackSwitch(paths, location);
    return;
  }
  if (fs.existsSync(nextManifestFile(paths))) fs.renameSync(nextManifestFile(paths), paths.manifestFile);
  writeLocation(paths, { folder: location.folder, original: location.original, switching: false });
}

function rollBackSwitch(paths: DataPaths, location: DataLocation): void {
  const { original } = location;
  const previous = location.previousOriginal ?? null;
  fs.rmSync(nextManifestFile(paths), { force: true });
  const renamed = original !== null && path.dirname(original) === path.dirname(paths.dataDir)
    && path.basename(original).startsWith(`${path.basename(paths.dataDir)}-original`);
  if (original !== null && !renamed) {
    removeDataEntry(paths.dataDir);
    fs.symlinkSync(original, paths.dataDir, 'junction');
    writeLocation(paths, { folder: original, original: previous, switching: false });
    return;
  }
  if (original !== null && fs.existsSync(original)) {
    removeDataEntry(paths.dataDir);
    fs.renameSync(original, paths.dataDir);
  }
  writeLocation(paths, { folder: null, original: previous, switching: false });
}

function nextManifestFile(paths: DataPaths): string {
  return `${paths.manifestFile}.next`;
}

function stampLibrary(folder: string): CopiedLibrary {
  const id = randomUUID();
  fs.writeFileSync(path.join(folder, LIBRARY_ID_FILE), id);
  return { id, database: fileIdentity(path.join(folder, DATABASE_FILE)) };
}

function isCopiedLibrary(folder: string, library: CopiedLibrary): boolean {
  try {
    return fs.readFileSync(path.join(folder, LIBRARY_ID_FILE), 'utf8') === library.id
      && fileIdentity(path.join(folder, DATABASE_FILE)) === library.database;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false;
    throw error;
  }
}

function fileIdentity(file: string): string {
  const info = fs.statSync(file, { bigint: true });
  return `${info.dev}:${info.ino}`;
}

async function retryWhileBlocked(run: () => void): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      run();
      return;
    } catch (error) {
      if (attempt >= BLOCKED_RETRIES || !BLOCKED_CODES.has(errorCode(error) ?? '')) throw error;
      await delay(BLOCKED_RETRY_MS);
    }
  }
}

function clearDataEntry(dataDir: string): string | null {
  if (isLink(dataDir) || isAbsentOrEmpty(dataDir)) {
    removeDataEntry(dataDir);
    return null;
  }
  if (hasLibrary(dataDir)) throw new Error(`${dataDir} contiene otra biblioteca de Studio.`);
  const setAside = unusedSibling(dataDir, 'apartada');
  fs.renameSync(dataDir, setAside);
  return setAside;
}

function removeDataEntry(dataDir: string): void {
  if (isLink(dataDir)) removeLink(dataDir);
  else if (fs.existsSync(dataDir)) fs.rmdirSync(dataDir);
}

function removeLink(link: string): void {
  try {
    fs.unlinkSync(link);
  } catch (error) {
    if (process.platform !== 'win32') throw error;
    fs.rmdirSync(link);
  }
}

function removeTree(entry: string): void {
  if (isLink(entry)) {
    removeLink(entry);
    return;
  }
  const info = fs.lstatSync(entry, { throwIfNoEntry: false });
  if (info === undefined) return;
  if (!info.isDirectory()) {
    fs.unlinkSync(entry);
    return;
  }
  for (const name of fs.readdirSync(entry)) removeTree(path.join(entry, name));
  fs.rmdirSync(entry);
}

function hasUncopiedChanges(original: string, manifest: Manifest): boolean {
  const info = fs.lstatSync(path.join(original, DATABASE_LOG), { bigint: true, throwIfNoEntry: false });
  if (info === undefined || info.size === 0n) return false;
  const copied = manifest.files.find(({ file }) => file === DATABASE_LOG);
  return copied === undefined || Number(info.size) !== copied.size || Number(info.mtimeMs) !== copied.mtimeMs;
}

function removeIfUnchanged(root: string, copied: CopiedFile): void {
  const file = path.join(root, copied.file);
  if (!isWithin(root, file)) return;
  try {
    const info = fs.lstatSync(file, { bigint: true });
    if (info.isFile() && Number(info.size) === copied.size && Number(info.mtimeMs) === copied.mtimeMs) fs.unlinkSync(file);
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw error;
  }
}

function removeEmptyFolders(folder: string): number {
  if (!fs.existsSync(folder)) return 0;
  let left = 0;
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    left += entry.isDirectory() ? removeEmptyFolders(path.join(folder, entry.name)) : 1;
  }
  if (left === 0) fs.rmdirSync(folder);
  return left;
}

function assertWritable(folder: string): void {
  try {
    const probe = fs.mkdtempSync(path.join(folder, '.cliphub-write-'));
    fs.writeFileSync(path.join(probe, 'probe'), 'ok');
    fs.rmSync(probe, { recursive: true });
  } catch (error) {
    throw new Error(`Studio no puede escribir en ${folder} (${errorCode(error) ?? String(error)}).`);
  }
}

function assertLinkable(paths: DataPaths, folder: string): void {
  const probe = `${paths.locationFile}.link-probe`;
  try {
    if (isLink(probe)) removeLink(probe);
    fs.symlinkSync(folder, probe, 'junction');
    fs.statSync(probe);
  } catch (error) {
    throw new Error(`Studio no puede usar una biblioteca en ${folder} (${errorCode(error) ?? String(error)}). Elige un disco de este PC.`);
  } finally {
    if (isLink(probe)) removeLink(probe);
  }
}

function assertLocalFolder(folder: string): void {
  if ([folder, path.resolve(folder)].some((each) => each.startsWith('\\\\'))) throw new Error('Elige una carpeta de un disco de este PC, no de una red.');
}

function writeLocation(paths: DataPaths, location: DataLocation): void {
  writeJson(paths.locationFile, location);
}

function writeJson(file: string, value: unknown): void {
  const temp = `${file}.tmp`;
  const handle = fs.openSync(temp, 'w');
  try {
    fs.writeFileSync(handle, JSON.stringify(value));
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(temp, file);
}

function readManifest(file: string): Manifest {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  const library = fieldOf(parsed, 'library');
  const files = fieldOf(parsed, 'files');
  const id = textOrNull(fieldOf(library, 'id'));
  const database = textOrNull(fieldOf(library, 'database'));
  if (id === null || database === null || !Array.isArray(files)) throw new Error(`${file} no es válido.`);
  return { library: { id, database }, files: files.filter(isCopiedFile), studioTemp: fieldOf(parsed, 'studioTemp') === true };
}

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isCopiedFile(value: unknown): value is CopiedFile {
  return typeof value === 'object' && value !== null
    && typeof Reflect.get(value, 'file') === 'string'
    && typeof Reflect.get(value, 'size') === 'number'
    && typeof Reflect.get(value, 'mtimeMs') === 'number';
}

function unusedSibling(dataDir: string, suffix: string): string {
  let candidate = `${dataDir}-${suffix}`;
  for (let index = 2; fs.existsSync(candidate); index += 1) candidate = `${dataDir}-${suffix}-${index}`;
  return candidate;
}

function hasLibrary(folder: string): boolean {
  return fs.existsSync(path.join(folder, DATABASE_FILE)) && !isPartialCopy(folder);
}

function isPartialCopy(folder: string): boolean {
  return fs.existsSync(path.join(folder, PARTIAL_MARKER));
}

function isOwnPartialCopy(folder: string, copyRecord: string): boolean {
  if (!isPartialCopy(folder) || !fs.existsSync(copyRecord)) return false;
  return JSON.parse(fs.readFileSync(copyRecord, 'utf8')) === fileIdentity(folder);
}

function createOwnFolder(target: string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    if (isLink(target)) removeLink(target);
    else if (fs.existsSync(target)) fs.rmdirSync(target);
    fs.mkdirSync(target);
  } catch (error) {
    throw new Error(`Studio no puede crear ${target} (${errorCode(error) ?? String(error)}). Borra esa carpeta o elige otra.`, { cause: error });
  }
}

function isAbsentOrEmpty(folder: string): boolean {
  try {
    return fs.readdirSync(folder).length === 0;
  } catch (error) {
    return errorCode(error) === 'ENOENT';
  }
}

function isLink(file: string): boolean {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch (error) {
    const code = errorCode(error);
    if (code !== 'ENOENT' && code !== 'ELOOP') throw error;
    return isListedAsLink(file);
  }
}

function isListedAsLink(file: string): boolean {
  try {
    return fs.readdirSync(path.dirname(file), { withFileTypes: true })
      .some((entry) => entry.name === path.basename(file) && entry.isSymbolicLink());
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false;
    throw error;
  }
}

function linkTarget(link: string): string | null {
  try {
    return path.resolve(path.dirname(link), fs.readlinkSync(link).replace(/^\\\\\?\\/, ''));
  } catch (error) {
    if (['EINVAL', 'ENOENT', 'ELOOP'].includes(errorCode(error) ?? '')) return null;
    throw error;
  }
}

function sameFolder(left: string, right: string): boolean {
  const first = fs.statSync(left, { bigint: true });
  const second = fs.statSync(right, { bigint: true });
  return first.dev === second.dev && first.ino === second.ino;
}

export function isWithin(folder: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(folder), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function nearestExisting(folder: string): string {
  let current = folder;
  while (!fs.existsSync(current) && path.dirname(current) !== current) current = path.dirname(current);
  return current;
}

function diskFreeBytes(folder: string): number {
  const stats = fs.statfsSync(folder);
  return stats.bavail * stats.bsize;
}

function noLocation(): DataLocation {
  return { folder: null, original: null, switching: false };
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function errorCode(error: unknown): string | null {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null;
}

function ignoreMissing(error: unknown): fs.Dirent[] {
  if (errorCode(error) === 'ENOENT') return [];
  throw error;
}

function ignoreVanished(error: unknown): null {
  if (errorCode(error) === 'ENOENT') return null;
  throw error;
}
