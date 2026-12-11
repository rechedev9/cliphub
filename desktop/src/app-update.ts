import { spawn, type SpawnOptions } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { downloadFile, fetchText, type DownloadOptions } from './http-download.ts';
import { closeWorkers, findStrayWorkers, type StrayWorker } from './studio-jobs.ts';
import { readOrchestratorWork, runningWorkName, WORK_UNREADABLE, type OrchestratorTarget, type WorkReading } from './studio-work.ts';
import { removeInstallMarker, takeInstallMarker, writeInstallMarker } from './update-install-marker.ts';
import { PRODUCT_NAME } from './product-name.ts';
import { isStorePackage } from './store-package.ts';

const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/rechedev9/cliphub/releases/latest';
const GITHUB_RELEASES_BASE = 'https://github.com/rechedev9/cliphub';
const UPDATE_FEED_HOSTS = new Set(['127.0.0.1', 'localhost']);
const UPDATE_FEED_IGNORED =
  '[update] CLIPHUB_UPDATE_FEED ignored: only http://127.0.0.1 or http://localhost is allowed\n';

const CHECKSUM_LINE = /^([a-f0-9]{64})  ([^\r\n]+)$/;
const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)$/;
const PROGRESS_THROTTLE_MS = 200;
const UPDATE_CAUSE_MAX_CHARS = 200;
const CLOSE_WORKERS_ACTION = 'close-workers';

export const APP_UPDATE_STATE = {
  unavailable: 'unavailable',
  store: 'store',
  idle: 'idle',
  checking: 'checking',
  current: 'current',
  available: 'available',
  downloading: 'downloading',
  ready: 'ready',
  installing: 'installing',
  error: 'error',
} as const;

export type AppUpdateStatus =
  | { state: typeof APP_UPDATE_STATE.unavailable }
  | { state: typeof APP_UPDATE_STATE.store }
  | { state: typeof APP_UPDATE_STATE.idle }
  | { state: typeof APP_UPDATE_STATE.checking }
  | { state: typeof APP_UPDATE_STATE.current; version: string }
  | { state: typeof APP_UPDATE_STATE.available; version: string; currentVersion: string }
  | {
    state: typeof APP_UPDATE_STATE.downloading;
    version: string;
    received: number;
    total: number | null;
  }
  | { state: typeof APP_UPDATE_STATE.ready; version: string }
  | { state: typeof APP_UPDATE_STATE.installing; version: string }
  | { state: typeof APP_UPDATE_STATE.error; message: string; action?: typeof CLOSE_WORKERS_ACTION; link?: string };

export type UpdateFailurePhase = 'check' | 'checksum' | 'download' | 'verify' | 'apply' | 'guard' | 'install';

export interface AppUpdateHost {
  currentVersion: string;
  isPackaged: boolean;
  storePackaged?: boolean;
  platform: NodeJS.Platform;
  userAgent: string;
  updatesDirectory: string;
  feedBase?: string | null;
  installMarkerPath?: string;
  diagnosticLogPath?: string;
  fetchText(url: string, options?: { signal?: AbortSignal; headers?: Record<string, string> }): Promise<string>;
  downloadFile(url: string, destination: string, options?: DownloadOptions): Promise<string>;
  spawnInstaller(installerPath: string): Promise<void>;
  runningWork(): Promise<WorkReading>;
  strayWorkers(): Promise<StrayWorker[]>;
  closeWorkers(workers: readonly StrayWorker[]): Promise<StrayWorker[]>;
  quitApp(): void;
  log(line: string): void;
  reportError?: (phase: UpdateFailurePhase, error: unknown) => void;
}

export type AppUpdateListener = (status: AppUpdateStatus) => void;

export function parseReleaseVersion(tag: string): string {
  const match = VERSION_PATTERN.exec(tag.trim());
  if (match === null) throw new Error(`unsupported release tag: ${tag}`);
  return `${match[1]}.${match[2]}.${match[3]}`;
}

export function compareVersions(left: string, right: string): number {
  const a = versionParts(left);
  const b = versionParts(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] < b[index]) return -1;
    if (a[index] > b[index]) return 1;
  }
  return 0;
}

export function installerAssetName(version: string): string {
  return `ClipHub.Studio.Setup.${parseReleaseVersion(version)}.exe`;
}

// Assisted silent NSIS skips the finish-page Run checkbox; `--force-run` starts the app after replace.
const INSTALLER_SPAWN_ARGS = ['/S', '--updated', '--force-run'] as const;

interface InstallerProcess {
  once(event: 'error', listener: (error: Error) => void): unknown;
  once(event: 'spawn', listener: () => void): unknown;
  unref(): void;
}

type SpawnInstallerProcess = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => InstallerProcess;

/** Starts the verified installer detached so it can replace the running app. */
export function spawnVerifiedInstaller(
  installerPath: string,
  spawnProcess: SpawnInstallerProcess = spawn,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(installerPath, [...INSTALLER_SPAWN_ARGS], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export function updateFeedBase(value: string | undefined, log: (line: string) => void): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    log(UPDATE_FEED_IGNORED);
    return null;
  }
  if (url.protocol !== 'http:' || !UPDATE_FEED_HOSTS.has(url.hostname)
    || url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    log(UPDATE_FEED_IGNORED);
    return null;
  }
  const base = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  log(`[update] local update feed active: ${base}\n`);
  return base;
}

export function releaseDownloadUrl(version: string, fileName: string, base = GITHUB_RELEASES_BASE): string {
  const normalized = parseReleaseVersion(version);
  if (fileName !== installerAssetName(normalized) && fileName !== 'SHA256SUMS.txt') {
    throw new Error(`unexpected release asset: ${fileName}`);
  }
  return `${base}/releases/download/v${normalized}/${fileName}`;
}

export function parseGithubLatestRelease(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error('GitHub latest release is not JSON');
  }
  if (!isRecord(parsed) || typeof parsed.tag_name !== 'string') {
    throw new Error('GitHub latest release is missing tag_name');
  }
  if (parsed.draft === true || parsed.prerelease === true) {
    throw new Error('GitHub latest release is not a stable build');
  }
  return parseReleaseVersion(parsed.tag_name);
}

export function checksumForFile(text: string, fileName: string): string {
  const lines = text.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  for (const line of lines) {
    const match = CHECKSUM_LINE.exec(line);
    if (match === null) throw new Error('invalid SHA256SUMS.txt line');
    if (match[2] === fileName) return match[1];
  }
  throw new Error(`SHA256SUMS.txt is missing ${fileName}`);
}

export function digestMatches(got: string, want: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(got) || !/^[a-f0-9]{64}$/.test(want)) return false;
  return timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(want, 'hex'));
}

type UpdateRun = {
  quiet: boolean;
  promoted: boolean;
  downloadingVersion: string | null;
  progress: { received: number; total: number | null };
};

function newUpdateRun(quiet: boolean): UpdateRun {
  return { quiet, promoted: false, downloadingVersion: null, progress: { received: 0, total: null } };
}

export class AppUpdateController {
  private readonly host: AppUpdateHost;
  private statusValue: AppUpdateStatus;
  private readonly listeners = new Set<AppUpdateListener>();
  private readonly work = new AbortController();
  private inFlight: Promise<void> | null = null;
  private lastProgressAt = 0;
  private failurePhase: UpdateFailurePhase = 'check';
  private readyInstaller: { version: string; path: string } | null = null;
  private backgroundFailed: string | null = null;
  private background: Promise<void> | null = null;
  private runState: UpdateRun = newUpdateRun(false);
  private guardRefusal: { strays: StrayWorker[] } | null = null;
  private installFailedNotice = false;

  constructor(host: AppUpdateHost) {
    this.host = host;
    this.statusValue = initialStatus(host);
    if (this.statusValue.state === APP_UPDATE_STATE.idle) this.reportUnfinishedInstall();
  }

  private reportUnfinishedInstall(): void {
    const markerPath = this.host.installMarkerPath;
    if (markerPath === undefined) return;
    const version = takeInstallMarker(markerPath);
    if (version === null || compareVersions(this.host.currentVersion, version) >= 0) return;
    this.host.log(`[update] install of ${version} did not complete; running ${this.host.currentVersion}\n`);
    try {
      this.host.reportError?.('install', new Error(`install of ${version} did not complete; running ${this.host.currentVersion}`));
    } catch {
      this.host.log('[update] could not report the unfinished install\n');
    }
    const logHint = this.host.diagnosticLogPath ? ` Revisa ${this.host.diagnosticLogPath}` : ' Revisa studio.log';
    this.installFailedNotice = true;
    this.statusValue = {
      state: APP_UPDATE_STATE.error,
      message: `La actualización a ${version} no se completó.${logHint} o descarga el instalador.`,
      link: `${GITHUB_RELEASES_BASE}/releases/tag/v${version}`,
    };
  }

  status(): AppUpdateStatus {
    return this.statusValue;
  }

  subscribe(listener: AppUpdateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.work.abort();
    this.listeners.clear();
  }

  async check({ quiet = false }: { quiet?: boolean } = {}): Promise<void> {
    if (updatesOff(this.statusValue)) return;
    if (!quiet) await this.waitForQuietRun();
    if (this.isBusy()) return;
    if (this.statusValue.state === APP_UPDATE_STATE.error
      && this.guardRefusal !== null
      && this.readyInstaller !== null) {
      this.setStatus({ state: APP_UPDATE_STATE.ready, version: this.readyInstaller.version });
      return;
    }
    if (!quiet) this.installFailedNotice = false;
    await this.run(() => this.performCheck(quiet), quiet);
  }

  /** The scheduled check: a newer version is fetched and verified unseen, so the button only offers Reiniciar. */
  async checkInBackground(): Promise<void> {
    if (updatesOff(this.statusValue)) return;
    if (this.installFailedNotice) return;
    if (this.isBusy()) return;
    const pending = this.runBackground();
    this.background = pending;
    try {
      await pending;
    } finally {
      if (this.background === pending) this.background = null;
    }
  }

  private async runBackground(): Promise<void> {
    await this.run(() => this.performBackground(), true);
    const failed = this.backgroundFailed;
    const shown = this.runState.promoted && this.statusValue.state === APP_UPDATE_STATE.error;
    if (failed !== null && !shown && this.statusValue.state !== APP_UPDATE_STATE.ready) {
      this.setStatus({ state: APP_UPDATE_STATE.available, version: failed, currentVersion: this.host.currentVersion });
    }
  }

  private async promoteBackground(background: Promise<void>): Promise<void> {
    this.host.log('[update] click during a background check: showing its progress\n');
    this.runState.quiet = false;
    this.runState.promoted = true;
    const version = this.runState.downloadingVersion;
    this.setStatus(version === null
      ? { state: APP_UPDATE_STATE.checking }
      : { state: APP_UPDATE_STATE.downloading, version, ...this.runState.progress });
    await background;
    if (this.statusValue.state === APP_UPDATE_STATE.ready || this.statusValue.state === APP_UPDATE_STATE.available) {
      await this.install();
    }
  }

  async install(): Promise<void> {
    if (updatesOff(this.statusValue)) return;
    if (this.background !== null && this.runState.quiet) {
      await this.promoteBackground(this.background);
      return;
    }
    if (this.statusValue.state === APP_UPDATE_STATE.error && (this.guardRefusal?.strays.length ?? 0) > 0 && !this.isBusy()) {
      await this.closeStraysAndInstall();
      return;
    }
    if (this.statusValue.state === APP_UPDATE_STATE.ready) {
      if (this.isBusy()) return;
      if (await this.refusedByGuard()) return;
      if (this.isBusy()) return;
      await this.run(() => this.performApply());
      return;
    }
    if (this.statusValue.state === APP_UPDATE_STATE.available) {
      if (this.isBusy()) return;
      const version = this.statusValue.version;
      await this.run(() => this.performDownload(version));
    }
  }

  private async waitForQuietRun(): Promise<void> {
    const pending = this.inFlight;
    if (pending === null
      || this.statusValue.state === APP_UPDATE_STATE.downloading
      || this.statusValue.state === APP_UPDATE_STATE.installing) {
      return;
    }
    this.setStatus({ state: APP_UPDATE_STATE.checking });
    await pending;
  }

  private async refusedByGuard(): Promise<boolean> {
    if (await this.refusedByWork()) return true;
    const strays = await this.host.strayWorkers();
    if (strays.length === 0) return false;
    this.refuse(
      `Siguen abiertos procesos de Studio sin trabajo: ${workerNames(strays)}. Ciérralos para actualizar.`,
      `stray workers ${workerNames(strays)}`,
      strays,
    );
    return true;
  }

  private async closeStraysAndInstall(): Promise<void> {
    const ready = this.readyInstaller;
    if (ready === null) return;
    const reported = this.guardRefusal?.strays ?? [];
    if (await this.refusedByWork()) return;
    const alive = (await this.host.strayWorkers())
      .filter((worker) => reported.some((seen) => seen.pid === worker.pid && seen.image === worker.image));
    const left = await this.host.closeWorkers(alive);
    if (left.length > 0) {
      this.refuse(
        `No se han podido cerrar ${workerNames(left)}. Ciérralos desde el Administrador de tareas y reintenta.`,
        `workers survived taskkill ${workerNames(left)}`,
      );
      return;
    }
    this.setStatus({ state: APP_UPDATE_STATE.ready, version: ready.version });
    await this.install();
  }

  private async refusedByWork(): Promise<boolean> {
    const work = await this.host.runningWork();
    if (work === null) return false;
    if (work === WORK_UNREADABLE) {
      this.refuse(
        'No se ha podido comprobar si hay trabajo en marcha. Reintenta en unos segundos; si sigue, reinicia Studio.',
        'running work unreadable',
      );
      return true;
    }
    this.refuse(`Hay ${runningWorkName(work)} en marcha. Reintenta cuando termine para instalar.`, `running ${work}`);
    return true;
  }

  private refuse(message: string, cause: string, strays: StrayWorker[] = []): void {
    this.host.log(`[update] waiting: ${cause}\n`);
    try {
      this.host.reportError?.('guard', new Error(cause));
    } catch (error) {
      this.host.log(`[update] could not report the refusal: ${String(error)}\n`);
    }
    this.setStatus(strays.length === 0
      ? { state: APP_UPDATE_STATE.error, message }
      : { state: APP_UPDATE_STATE.error, message, action: CLOSE_WORKERS_ACTION });
    this.guardRefusal = { strays };
  }

  private isBusy(): boolean {
    return this.inFlight !== null
      || this.statusValue.state === APP_UPDATE_STATE.downloading
      || this.statusValue.state === APP_UPDATE_STATE.installing;
  }

  private async run(work: () => Promise<void>, quiet = false): Promise<void> {
    this.runState = newUpdateRun(quiet);
    const pending = work().catch((error: unknown) => {
      this.host.log(`[update] phase=${this.failurePhase} ${String(error)}\n`);
      try {
        this.host.reportError?.(this.failurePhase, error);
      } catch {
        // Diagnostics must never hide the updater's original failure.
      }
      if (this.runState.quiet) return;
      this.readyInstaller = null;
      this.setStatus({
        state: APP_UPDATE_STATE.error,
        message: userFacingUpdateError(error),
      });
    }).finally(() => {
      if (this.inFlight === pending) {
        this.inFlight = null;
        this.runState.quiet = false;
      }
    });
    this.inFlight = pending;
    await pending;
  }

  private async performCheck(quiet: boolean): Promise<void> {
    this.failurePhase = 'check';
    if (!quiet) this.setStatus({ state: APP_UPDATE_STATE.checking });
    const latest = await this.latestRelease();
    if (compareVersions(latest, this.host.currentVersion) <= 0) {
      this.readyInstaller = null;
      this.setStatus({ state: APP_UPDATE_STATE.current, version: this.host.currentVersion });
      return;
    }
    if (this.readyInstaller?.version === latest) {
      this.setStatus({ state: APP_UPDATE_STATE.ready, version: latest });
      return;
    }
    this.readyInstaller = null;
    this.setStatus({
      state: APP_UPDATE_STATE.available,
      version: latest,
      currentVersion: this.host.currentVersion,
    });
  }

  private async latestRelease(): Promise<string> {
    return parseGithubLatestRelease(
      await this.host.fetchText(this.host.feedBase ? `${this.host.feedBase}/releases/latest` : GITHUB_LATEST_RELEASE_URL, {
        signal: this.work.signal,
        headers: this.apiHeaders(),
      }),
    );
  }

  private async performBackground(): Promise<void> {
    this.failurePhase = 'check';
    const latest = await this.latestRelease();
    if (compareVersions(latest, this.host.currentVersion) <= 0) {
      this.readyInstaller = null;
      this.backgroundFailed = null;
      this.setStatus({ state: APP_UPDATE_STATE.current, version: this.host.currentVersion });
      return;
    }
    if (this.readyInstaller?.version === latest) {
      this.setStatus({ state: APP_UPDATE_STATE.ready, version: latest });
      return;
    }
    // A version that failed in the background waits for the user's click instead of failing on every check.
    if (this.backgroundFailed === latest) return;
    this.backgroundFailed = latest;
    await this.performDownload(latest, { quiet: this.runState.quiet });
    this.backgroundFailed = null;
  }

  private async performDownload(version: string, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
    const fileName = installerAssetName(version);
    const releases = this.host.feedBase ?? GITHUB_RELEASES_BASE;
    const installerUrl = releaseDownloadUrl(version, fileName, releases);
    const checksumUrl = releaseDownloadUrl(version, 'SHA256SUMS.txt', releases);
    this.runState.downloadingVersion = version;
    if (!quiet) {
      this.setStatus({ state: APP_UPDATE_STATE.downloading, version, received: 0, total: null });
    }

    this.failurePhase = 'checksum';
    const sums = await this.host.fetchText(checksumUrl, {
      signal: this.work.signal,
      headers: this.downloadHeaders(),
    });
    const expected = checksumForFile(sums, fileName);

    this.failurePhase = 'download';
    const destination = path.join(this.host.updatesDirectory, fileName);
    // An installer verified by an earlier launch is still on disk: no second download.
    if (digestMatches(await fileDigest(destination), expected)) {
      this.readyInstaller = { version, path: destination };
      this.setStatus({ state: APP_UPDATE_STATE.ready, version });
      return;
    }
    fs.mkdirSync(this.host.updatesDirectory, { recursive: true });
    let digest: string;
    try {
      digest = await this.host.downloadFile(installerUrl, destination, {
        signal: this.work.signal,
        headers: this.downloadHeaders(),
        onProgress: (received, total) => this.reportProgress(version, received, total),
      });
    } catch (error) {
      fs.rmSync(destination, { force: true });
      throw error;
    }
    this.failurePhase = 'verify';
    if (!digestMatches(digest, expected)) {
      fs.rmSync(destination, { force: true });
      throw new Error('installer sha256 mismatch');
    }
    removeOtherInstallers(this.host.updatesDirectory, fileName);
    this.readyInstaller = { version, path: destination };
    this.setStatus({ state: APP_UPDATE_STATE.ready, version });
  }

  private async performApply(): Promise<void> {
    this.failurePhase = 'apply';
    const ready = this.readyInstaller;
    if (ready === null || this.statusValue.state !== APP_UPDATE_STATE.ready) {
      throw new Error('no verified installer is ready');
    }
    if (path.basename(ready.path) !== installerAssetName(ready.version)) {
      throw new Error('installer path does not match the verified asset');
    }
    this.setStatus({ state: APP_UPDATE_STATE.installing, version: ready.version });
    const markerPath = this.host.installMarkerPath;
    if (markerPath !== undefined) writeInstallMarker(markerPath, ready.version);
    try {
      await this.host.spawnInstaller(ready.path);
    } catch (error) {
      if (markerPath !== undefined) removeInstallMarker(markerPath);
      throw error;
    }
    this.host.quitApp();
  }

  private reportProgress(version: string, received: number, total: number | undefined): void {
    this.runState.progress = { received, total: total ?? null };
    if (this.runState.quiet) return;
    const now = Date.now();
    if (now - this.lastProgressAt < PROGRESS_THROTTLE_MS && total !== undefined && received < total) {
      return;
    }
    this.lastProgressAt = now;
    this.setStatus({
      state: APP_UPDATE_STATE.downloading,
      version,
      received,
      total: total ?? null,
    });
  }

  private apiHeaders(): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      'User-Agent': this.host.userAgent,
    };
  }

  private downloadHeaders(): Record<string, string> {
    return { 'User-Agent': this.host.userAgent };
  }

  private setStatus(status: AppUpdateStatus): void {
    this.statusValue = status;
    this.guardRefusal = null;
    for (const listener of this.listeners) listener(status);
  }
}

export function createDefaultAppUpdateHost(input: {
  currentVersion: string;
  isPackaged: boolean;
  platform: NodeJS.Platform;
  updatesDirectory: string;
  spawnInstaller: (installerPath: string) => Promise<void>;
  quitApp: () => void;
  log: (line: string) => void;
  reportError?: AppUpdateHost['reportError'];
  orchestrator: () => OrchestratorTarget | null;
  workerRoots: readonly string[];
}): AppUpdateHost {
  const unreadable = (error: string): void => {
    input.log(`[update] could not read running work: ${error}\n`);
    input.reportError?.('guard', new Error(error));
  };
  const userAgent = `ClipHub-Studio/${input.currentVersion}`;
  return {
    ...input,
    userAgent,
    storePackaged: isStorePackage(),
    feedBase: updateFeedBase(process.env.CLIPHUB_UPDATE_FEED, input.log),
    runningWork: () => readOrchestratorWork(input.orchestrator(), unreadable),
    strayWorkers: () => findStrayWorkers({ roots: input.workerRoots, onError: unreadable }),
    closeWorkers: (workers) => closeWorkers(workers),
    installMarkerPath: path.join(path.dirname(input.updatesDirectory), 'update-installing.json'),
    diagnosticLogPath: path.join(path.dirname(input.updatesDirectory), 'studio.log'),
    fetchText: (url, options) => fetchText(url, options),
    downloadFile,
  };
}

function initialStatus(host: AppUpdateHost): AppUpdateStatus {
  if (host.storePackaged === true) return { state: APP_UPDATE_STATE.store };
  if (host.isPackaged && host.platform === 'win32') return { state: APP_UPDATE_STATE.idle };
  return { state: APP_UPDATE_STATE.unavailable };
}

function updatesOff(status: AppUpdateStatus): boolean {
  return status.state === APP_UPDATE_STATE.unavailable || status.state === APP_UPDATE_STATE.store;
}

async function fileDigest(file: string): Promise<string> {
  if (!fs.existsSync(file)) return '';
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function workerNames(workers: readonly StrayWorker[]): string {
  return workers.map((worker) => `${worker.image} (PID ${worker.pid})`).join(', ');
}

function removeOtherInstallers(directory: string, keep: string): void {
  for (const entry of fs.readdirSync(directory)) {
    if (entry !== keep) fs.rmSync(path.join(directory, entry), { recursive: true, force: true });
  }
}

function versionParts(version: string): [number, number, number] {
  const match = VERSION_PATTERN.exec(version);
  if (match === null) throw new Error(`unsupported version: ${version}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function userFacingUpdateError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const cause = text.split(/\r?\n/)[0]?.trim().slice(0, UPDATE_CAUSE_MAX_CHARS) ?? '';
  const advice = updateErrorAdvice(text);
  return cause === '' ? advice : `${advice} Causa: ${cause}`;
}

function updateErrorAdvice(text: string): string {
  if (text.includes('sha256 mismatch')) {
    return 'El instalador no coincide con SHA256SUMS.txt. Vuelve a intentarlo.';
  }
  if (text.includes('HTTP 403') || text.includes('HTTP 429')) {
    return 'GitHub ha limitado la consulta. Prueba de nuevo en unos minutos.';
  }
  if (text.includes('HTTP ') || text.includes('timed out') || text.includes('ENOTFOUND')) {
    return 'No se ha podido consultar GitHub Releases. Comprueba la red y reintenta.';
  }
  return `No se ha podido actualizar ${PRODUCT_NAME}. Reintenta o descarga el instalador desde GitHub Releases.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
