import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PRODUCT_NAME } from './product-name.ts';

const PARTIAL_MARKER = '.cliphub-move-incomplete';
const DATABASE_FILE = 'jobs.db';
export const NEW_FOLDER_NAME = PRODUCT_NAME;
const SKIPPED_ROOT_ENTRIES = new Set(['tmp', '.cliphub.lock', PARTIAL_MARKER]);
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
    };
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return noLocation();
    throw new Error(`No se ha podido leer ${locationFile}: ${String(error)}`);
  }
}

export function currentDataFolder(dataDir: string): string {
  if (!isLink(dataDir)) return dataDir;
  const target = fs.readlinkSync(dataDir).replace(/^\\\\\?\\/, '');
  return path.resolve(path.dirname(dataDir), target);
}

export function checkDataFolder(paths: DataPaths): { missing: string | null } {
  recoverInterruptedSwitch(paths);
  const location = readDataLocation(paths.locationFile);
  if (isLink(paths.dataDir)) {
    const target = currentDataFolder(paths.dataDir);
    return { missing: hasLibrary(target) ? null : target };
  }
  if (location.folder === null) return { missing: null };
  if (isAbsentOrEmpty(paths.dataDir)) {
    if (!hasLibrary(location.folder)) return { missing: location.folder };
    linkDataFolder(paths, location.folder);
    return { missing: null };
  }
  writeLocation(paths, { ...location, folder: null });
  return { missing: null };
}

export function libraryFolderIn(chosen: string): string | null {
  return [chosen, path.join(chosen, NEW_FOLDER_NAME)].find(hasLibrary) ?? null;
}

export function linkDataFolder(paths: DataPaths, target: string): void {
  removeDataEntry(paths.dataDir);
  fs.mkdirSync(path.dirname(paths.dataDir), { recursive: true });
  fs.symlinkSync(target, paths.dataDir, 'junction');
  const location = readDataLocation(paths.locationFile);
  const original = location.original !== null && fs.existsSync(location.original) && sameFolder(location.original, target)
    ? null
    : location.original;
  writeLocation(paths, { folder: target, original, switching: false });
}

export function startEmptyLibrary(paths: DataPaths, target: string): void {
  if (!isAbsentOrEmpty(target)) throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, DATABASE_FILE), '', { flag: 'wx' });
  linkDataFolder(paths, target);
}

export async function folderBytes(folder: string): Promise<number> {
  const seen = new Set<string>();
  let total = 0;
  const pending = [folder];
  for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    for (const entry of await fs.promises.readdir(dir, { withFileTypes: true }).catch(ignoreMissing)) {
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
  if (chosen.startsWith('\\\\')) throw new Error('Elige una carpeta de un disco de este PC, no de una red.');
  const source = currentDataFolder(paths.dataDir);
  const target = isAbsentOrEmpty(chosen) || isPartialCopy(chosen) ? chosen : path.join(chosen, NEW_FOLDER_NAME);
  for (const folder of [source, paths.dataDir, ...options.forbidden]) {
    if (isWithin(folder, target)) throw new Error(`La carpeta no puede estar dentro de ${folder}.`);
  }
  if (isWithin(target, source)) throw new Error('La carpeta nueva no puede contener la actual.');
  if (!isAbsentOrEmpty(target) && !isPartialCopy(target)) {
    throw new Error(`${target} ya tiene archivos. Elige una carpeta vacía.`);
  }
  const existing = nearestExisting(target);
  assertWritable(existing);
  assertLinkable(paths, existing);
  const bytes = await folderBytes(source);
  const freeBytes = (options.freeBytes ?? diskFreeBytes)(existing);
  if (freeBytes < bytes + FREE_SPACE_MARGIN_BYTES) {
    throw new Error(`No hay espacio libre suficiente: hacen falta ${formatBytes(bytes + FREE_SPACE_MARGIN_BYTES)} y quedan ${formatBytes(freeBytes)}.`);
  }
  return { source, target, bytes, freeBytes };
}

export async function copyLibrary(options: CopyOptions): Promise<CopiedFile[]> {
  const { source, target, bytes } = options.plan;
  const created = !fs.existsSync(target);
  if (!created) emptyPartialCopy(target);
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

export function switchDataFolder(paths: DataPaths, plan: MovePlan, copied: readonly CopiedFile[]): void {
  const wasLink = isLink(paths.dataDir);
  const original = wasLink ? plan.source : unusedSibling(paths.dataDir);
  writeJson(paths.manifestFile, copied);
  writeLocation(paths, { folder: plan.target, original, switching: true });
  try {
    if (wasLink) fs.unlinkSync(paths.dataDir);
    else fs.renameSync(paths.dataDir, original);
    fs.symlinkSync(plan.target, paths.dataDir, 'junction');
    fs.rmSync(path.join(plan.target, PARTIAL_MARKER), { force: true });
  } catch (error) {
    rollBackSwitch(paths, readDataLocation(paths.locationFile));
    throw error;
  }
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
    for (const copied of readManifest(paths.manifestFile)) removeIfUnchanged(original, copied);
    fs.rmSync(path.join(original, 'tmp'), { recursive: true, force: true });
    fs.rmSync(path.join(original, '.cliphub.lock'), { force: true });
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

async function copyAndVerify(options: CopyOptions, run: CopyRun): Promise<CopiedFile[]> {
  const { entries, folders } = listLibrary(run.source);
  const first = new Map<string, string>();
  const digests = new Map<string, string>();
  let doneBytes = 0;
  const advance = (phase: MoveProgress['phase'], bytes: number): void => {
    doneBytes += bytes;
    options.onProgress({ phase, doneBytes, totalBytes: run.totalBytes });
  };
  for (const folder of folders) fs.mkdirSync(path.join(run.target, folder), { recursive: true });
  for (const entry of entries) {
    options.signal.throwIfAborted();
    const destination = path.join(run.target, entry.file);
    const linked = first.get(entry.identity);
    if (linked !== undefined && tryHardLink(path.join(run.target, linked), destination)) continue;
    const digest = await copyFile({
      from: path.join(run.source, entry.file), to: destination, signal: options.signal,
      onBytes: (bytes) => advance('copy', bytes),
    });
    await fs.promises.utimes(destination, entry.mtime, entry.mtime);
    digests.set(entry.file, digest);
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
  return entries.map(({ file, size, mtimeMs }) => ({ file, size, mtimeMs }));
}

function listLibrary(source: string): { entries: CopyEntry[]; folders: string[] } {
  const entries: CopyEntry[] = [];
  const folders: string[] = [];
  const walk = (relative: string): void => {
    for (const entry of fs.readdirSync(path.join(source, relative), { withFileTypes: true })) {
      if (relative === '' && SKIPPED_ROOT_ENTRIES.has(entry.name)) continue;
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
  return { entries, folders };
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
    && currentDataFolder(paths.dataDir) === path.resolve(location.folder) && hasLibrary(location.folder);
  if (!switched) {
    rollBackSwitch(paths, location);
    return;
  }
  writeLocation(paths, { ...location, switching: false });
}

function rollBackSwitch(paths: DataPaths, location: DataLocation): void {
  const { original } = location;
  const renamed = original !== null && path.dirname(original) === path.dirname(paths.dataDir)
    && path.basename(original).startsWith(`${path.basename(paths.dataDir)}-original`);
  if (original !== null && !renamed) {
    removeDataEntry(paths.dataDir);
    fs.symlinkSync(original, paths.dataDir, 'junction');
    writeLocation(paths, { folder: original, original: null, switching: false });
    return;
  }
  if (original !== null && fs.existsSync(original)) {
    removeDataEntry(paths.dataDir);
    fs.renameSync(original, paths.dataDir);
  }
  writeLocation(paths, { folder: null, original: null, switching: false });
}

function removeDataEntry(dataDir: string): void {
  if (isLink(dataDir)) fs.unlinkSync(dataDir);
  else if (fs.existsSync(dataDir)) fs.rmdirSync(dataDir);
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
    if (name !== PARTIAL_MARKER) fs.rmSync(path.join(target, name), { recursive: true, force: true });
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
    fs.symlinkSync(folder, probe, 'junction');
    fs.statSync(probe);
  } catch (error) {
    throw new Error(`Studio no puede usar una biblioteca en ${folder} (${errorCode(error) ?? String(error)}). Elige un disco de este PC.`);
  } finally {
    if (isLink(probe)) fs.unlinkSync(probe);
  }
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

function readManifest(file: string): CopiedFile[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error(`${file} no es válido.`);
  return parsed.filter(isCopiedFile);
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
    if (errorCode(error) === 'ENOENT') return false;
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
