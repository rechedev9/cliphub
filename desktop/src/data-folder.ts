import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PRODUCT_NAME } from './product-name.ts';

const PARTIAL_MARKER = '.cliphub-move-incomplete';
const DATABASE_FILE = 'jobs.db';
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

export function checkDataFolder(paths: DataPaths): { missing: string | null } {
  recoverInterruptedSwitch(paths);
  const location = readDataLocation(paths.locationFile);
  if (isLink(paths.dataDir)) {
    if (hasLibrary(paths.dataDir)) return { missing: null };
    return { missing: linkTarget(paths.dataDir) ?? location.folder ?? paths.dataDir };
  }
  if (location.folder === null) return { missing: null };
  if (isAbsentOrEmpty(paths.dataDir)) {
    try {
      linkDataFolder(paths, location.folder);
    } catch {
      return { missing: location.folder };
    }
    return { missing: null };
  }
  writeLocation(paths, { ...location, folder: null });
  return { missing: null };
}

export function libraryFolderIn(chosen: string): string | null {
  return [chosen, path.join(chosen, NEW_FOLDER_NAME)].find(hasLibrary) ?? null;
}

export function linkDataFolder(paths: DataPaths, target: string): void {
  assertUsableFolder(paths, target);
  if (!hasLibrary(target)) throw new Error(`${target} no contiene una biblioteca de Studio.`);
  const previous = isLink(paths.dataDir) ? linkTarget(paths.dataDir) : null;
  removeDataEntry(paths.dataDir);
  fs.mkdirSync(path.dirname(paths.dataDir), { recursive: true });
  try {
    fs.symlinkSync(target, paths.dataDir, 'junction');
    if (!hasLibrary(paths.dataDir)) throw new Error(`Studio no puede abrir la biblioteca de ${target}. Elige un disco de este PC.`);
  } catch (error) {
    removeDataEntry(paths.dataDir);
    if (previous !== null) fs.symlinkSync(previous, paths.dataDir, 'junction');
    throw error;
  }
  const location = readDataLocation(paths.locationFile);
  const original = location.original !== null && fs.existsSync(location.original) && sameFolder(location.original, target)
    ? null
    : location.original;
  writeLocation(paths, { folder: target, original, switching: false });
}

export function startEmptyLibrary(paths: DataPaths, target: string): void {
  assertUsableFolder(paths, target);
  if (!isAbsentOrEmpty(target)) throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, DATABASE_FILE), '', { flag: 'wx' });
  linkDataFolder(paths, target);
}

export function originalLibrary(paths: DataPaths): string | null {
  const { original } = readDataLocation(paths.locationFile);
  return original !== null && hasLibrary(original) ? original : null;
}

export function useOriginalCopy(paths: DataPaths): void {
  const original = originalLibrary(paths);
  if (original === null) throw new Error('No queda ninguna copia original.');
  if (path.dirname(original) === path.dirname(paths.dataDir)) {
    removeDataEntry(paths.dataDir);
    fs.renameSync(original, paths.dataDir);
    writeLocation(paths, { folder: null, original: null, switching: false });
  } else {
    linkDataFolder(paths, original);
  }
  fs.rmSync(paths.manifestFile, { force: true });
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
  const chosen = path.resolve(options.chosen);
  assertLocalFolder(chosen);
  const source = currentDataFolder(paths.dataDir);
  const target = isAbsentOrEmpty(chosen) || isPartialCopy(chosen) ? chosen : path.join(chosen, NEW_FOLDER_NAME);
  for (const folder of [source, paths.dataDir, ...options.forbidden]) {
    if (isWithin(folder, target)) throw new Error(`La carpeta no puede estar dentro de ${folder}.`);
  }
  if (isWithin(target, source)) throw new Error('La carpeta nueva no puede contener la actual.');
  if (!isAbsentOrEmpty(target) && !isPartialCopy(target)) {
    throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  }
  assertUsableFolder(paths, target);
  const skipped = skippedRootEntries(source);
  const bytes = await folderBytes(source, skipped);
  const freeBytes = (options.freeBytes ?? diskFreeBytes)(nearestExisting(target));
  const alreadyThere = isPartialCopy(target) ? await folderBytes(target, skipped) : 0;
  const neededBytes = Math.max(bytes - alreadyThere, 0) + FREE_SPACE_MARGIN_BYTES;
  if (freeBytes < neededBytes) {
    throw new Error(`No hay espacio libre suficiente: hacen falta ${formatBytes(neededBytes)} y quedan ${formatBytes(freeBytes)}.`);
  }
  return { source, target, bytes, freeBytes };
}

export async function copyLibrary(options: CopyOptions): Promise<LibraryCopy> {
  const { source, target, bytes } = options.plan;
  const created = !fs.existsSync(target);
  if (!isAbsentOrEmpty(target) && !isPartialCopy(target)) throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, PARTIAL_MARKER), '');
  try {
    return await copyAndVerify(options, { source, target, totalBytes: bytes * 2 });
  } catch (error) {
    emptyPartialCopy(target);
    if (created) fs.rmdirSync(target);
    else fs.rmSync(path.join(target, PARTIAL_MARKER), { force: true });
    throw error;
  }
}

export async function switchDataFolder(paths: DataPaths, plan: MovePlan, copied: LibraryCopy): Promise<void> {
  const wasLink = isLink(paths.dataDir);
  const original = wasLink ? plan.source : unusedSibling(paths.dataDir);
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
  fs.renameSync(nextManifestFile(paths), paths.manifestFile);
  writeLocation(paths, { folder: plan.target, original, switching: false });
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
    const manifest = readManifest(paths.manifestFile);
    if (!isCopiedLibrary(paths.dataDir, manifest.library)) {
      throw new Error(`La biblioteca en uso no es la que se copió desde ${original}; no se borra, porque puede ser la única copia.`);
    }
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

interface CopyRun {
  source: string;
  target: string;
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
  const { entries, folders, studioTemp } = listLibrary(run.source);
  const first = new Map<string, string>();
  const digests = new Map<string, string>();
  let doneBytes = 0;
  const advance = (phase: MoveProgress['phase'], bytes: number): void => {
    doneBytes += bytes;
    options.onProgress({ phase, doneBytes, totalBytes: run.totalBytes });
  };
  removeExtras(run.target, new Set(entries.map((entry) => entry.file)), new Set(folders));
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

function listLibrary(source: string): { entries: CopyEntry[]; folders: string[]; studioTemp: boolean } {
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

function removeExtras(target: string, files: ReadonlySet<string>, folders: ReadonlySet<string>): void {
  if (!isPartialCopy(target)) return;
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(target, relative), { withFileTypes: true })) {
      if (relative === '' && entry.name === PARTIAL_MARKER) continue;
      const file = path.join(relative, entry.name);
      if (entry.isDirectory() && folders.has(file)) walk(file);
      else if (!entry.isFile() || !files.has(file)) removeTree(path.join(target, file));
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
    && linkTarget(paths.dataDir) === path.resolve(location.folder) && hasLibrary(location.folder);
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

function emptyPartialCopy(target: string): void {
  if (!isPartialCopy(target)) return;
  for (const name of fs.readdirSync(target)) {
    if (name !== PARTIAL_MARKER) removeTree(path.join(target, name));
  }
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
  if (path.resolve(folder).startsWith('\\\\')) throw new Error('Elige una carpeta de un disco de este PC, no de una red.');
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

function unusedSibling(dataDir: string): string {
  let candidate = `${dataDir}-original`;
  for (let index = 2; fs.existsSync(candidate); index += 1) candidate = `${dataDir}-original-${index}`;
  return candidate;
}

function hasLibrary(folder: string): boolean {
  return fs.existsSync(path.join(folder, DATABASE_FILE)) && !isPartialCopy(folder);
}

function isPartialCopy(folder: string): boolean {
  return fs.existsSync(path.join(folder, PARTIAL_MARKER));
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
