import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { downloadFile } from './http-download.ts';
import { copyAndHash } from './copy-and-hash.ts';
import { psQuote } from './escaping.ts';
import { PINNED_HLAE_TOOL } from './hlae-tool.ts';
import { compareHLAEVersions, type HLAERelease } from './hlae-latest.ts';

export type RuntimeToolName = 'hlae' | 'ffmpeg' | 'ytdlp';

export type RuntimeToolStatusReporter = (name: RuntimeToolName, detail?: string) => void;

export interface RuntimeToolProvisioningOptions {
  toolsDir: string;
  logLine: (text: string) => void;
  platform?: NodeJS.Platform;
  signal?: AbortSignal;
  maxInstallTimeMs?: number;
  bundledHLAEArchive?: string;
  /** Latest official HLAE; Studio installs it when newer than the bundled pin. */
  resolveLatestHLAE?: (signal?: AbortSignal) => Promise<HLAERelease | null>;
  hlaeLookupBudgetMs?: number;
  sha256File?: (filePath: string) => string;
  testOnlyTreeSha256?: Partial<Record<RuntimeToolName, string>>;
  download?: typeof downloadFile;
  extractArchive?: (archive: string, destination: string, signal: AbortSignal) => Promise<void>;
}

export interface RuntimeToolPaths {
  hlae: string;
  ffmpeg: string;
  ytdlp: string;
}

export interface RuntimeToolEnvironment {
  ZV_HLAE_PATH?: string;
  ZV_FFMPEG_PATH?: string;
  ZV_FFPROBE_PATH?: string;
  ZV_YTDLP_PATH?: string;
}

interface RuntimeToolSpec {
  version: string;
  url: string;
  sha256: string;
  // Absent for a latest HLAE release: its archive digest comes from GitHub and
  // the extracted tree digest is recorded in the install marker.
  treeSha256?: string;
  kind: 'zip' | 'exe';
  exeRel: string;
  requiredRel: readonly string[];
  // Files the tool writes into its own folder at runtime; not part of the tree.
  runtimeWrittenRel?: readonly string[];
  timeoutMs: number;
}

interface RuntimeToolFileDigest {
  path: string;
  sha256: string;
}

interface RuntimeToolInstallMarker {
  files: readonly RuntimeToolFileDigest[];
  schemaVersion: 2;
  sourceSha256: string;
  treeSha256?: string;
  version: string;
}

const FFMPEG_RELEASE_DIR = 'ffmpeg-n8.1-latest-win64-gpl-shared-8.1';
const FFMPEG_EXE = path.join(FFMPEG_RELEASE_DIR, 'bin', 'ffmpeg.exe');
const FFPROBE_EXE = path.join(FFMPEG_RELEASE_DIR, 'bin', 'ffprobe.exe');

// zv-recorder writes HLAE's ffmpeg.ini on every capture.
const HLAE_RUNTIME_WRITTEN_REL = ['ffmpeg/ffmpeg.ini'] as const;

// Pinned under userData. HLAE comes from the installer bundle when present.
const RUNTIME_TOOLS: Record<RuntimeToolName, RuntimeToolSpec> = {
  hlae: {
    ...PINNED_HLAE_TOOL,
    requiredRel: [PINNED_HLAE_TOOL.exeRel],
    runtimeWrittenRel: HLAE_RUNTIME_WRITTEN_REL,
  },
  ffmpeg: {
    version: 'n8.1.2-30-g45f1910444-20260723',
    url: 'https://github.com/rechedev9/cliphub/releases/download/v2.2.12/ffmpeg-n8.1-win64-gpl-shared.zip',
    sha256: 'c22260c1b2d5f2e499e5bb9c5ab32224ff6bf3da79beb7543a955b4b31a4c03c',
    treeSha256: '8f5c301e5f090feee829b23b0ba1bb478d6377f7d8778e38f50b50f613bfa53e',
    kind: 'zip',
    exeRel: FFMPEG_EXE,
    requiredRel: [FFMPEG_EXE, FFPROBE_EXE],
    timeoutMs: 300_000,
  },
  ytdlp: {
    version: '2026.10.26',
    url: 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.10.26/yt-dlp.exe',
    sha256: 'f5389d3698ecde4ef06f4e6b1ce0294fe9ac1396228c8990b8d3416d6d177a7d',
    treeSha256: '7ffdad1cc21bd43adb3bac116c0d1158928c9148c0c8b371e2363625751c0b6a',
    kind: 'exe',
    exeRel: 'yt-dlp.exe',
    requiredRel: ['yt-dlp.exe'],
    timeoutMs: 90_000,
  },
};

export const RUNTIME_TOOL_LABELS: Record<RuntimeToolName, string> = {
  hlae: 'HLAE',
  ffmpeg: 'FFmpeg',
  ytdlp: 'yt-dlp',
};

const INSTALL_MARKER = '.cliphub-install.json';
const INSTALL_MARKER_SCHEMA_VERSION = 2;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const PROGRESS_REPORT_MIN_INTERVAL_MS = 1000;
const HLAE_LOOKUP_BOOT_BUDGET_MS = 1500;
// Version folders a newer pin replaces; anything else in a tool's folder is the user's.
const OBSOLETE_VERSION_DIRS: Partial<Record<RuntimeToolName, RegExp>> = {
  hlae: /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*)?$/,
  ytdlp: /^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/,
};

type HLAELookupResult =
  | { ok: true; candidate: RuntimeToolSpec | null }
  | { ok: false; error: unknown };

interface HLAEProvisionResult {
  executable: string;
  activeVersion: string;
  pendingLookup: Promise<HLAELookupResult> | null;
}

interface BackgroundHLAEInstall {
  controller: AbortController;
  done: Promise<void>;
}

const backgroundHLAEInstalls = new Map<string, BackgroundHLAEInstall>();

/** Installs pinned tools concurrently; cache hits skip the network. */
export async function provisionRuntimeTools(
  options: RuntimeToolProvisioningOptions,
  onStatus?: RuntimeToolStatusReporter,
): Promise<RuntimeToolEnvironment> {
  if ((options.platform ?? process.platform) !== 'win32') return {};
  throwIfProvisioningAborted(options.signal);
  await stopBackgroundHLAEInstall(options.toolsDir);
  throwIfProvisioningAborted(options.signal);

  const [hlae, ffmpeg, ytdlp] = await Promise.all([
    provisionHLAE(options, onStatus),
    provisionRuntimeTool(options, 'ffmpeg', onStatus),
    provisionRuntimeTool(options, 'ytdlp', onStatus),
  ]);
  throwIfProvisioningAborted(options.signal);
  for (const [tool, executable] of [['hlae', hlae.executable], ['ytdlp', ytdlp]] as const) {
    if (executable) cleanupObsoleteToolVersions({ toolsDir: options.toolsDir, tool, executable, logLine: options.logLine });
  }
  if (hlae.pendingLookup) startBackgroundHLAEInstall(options, hlae.activeVersion, hlae.pendingLookup);
  return runtimeToolEnvironment({ hlae: hlae.executable, ffmpeg, ytdlp });
}

async function stopBackgroundHLAEInstall(toolsDir: string): Promise<void> {
  const key = path.resolve(toolsDir);
  const pending = backgroundHLAEInstalls.get(key);
  if (!pending) return;
  pending.controller.abort();
  await pending.done;
}

function startHLAELookup(
  resolveLatestHLAE: (signal?: AbortSignal) => Promise<HLAERelease | null>,
  pinned: RuntimeToolSpec,
  signal?: AbortSignal,
): Promise<HLAELookupResult> {
  return (async (): Promise<HLAELookupResult> => {
    try {
      const latest = await resolveLatestHLAE(signal);
      return { ok: true, candidate: latest ? { ...pinned, ...latest, treeSha256: undefined } : null };
    } catch (error) {
      return { ok: false, error };
    }
  })();
}

function waitForHLAELookup(
  lookup: Promise<HLAELookupResult>,
  budgetMs: number,
  signal?: AbortSignal,
): Promise<HLAELookupResult | null> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('runtime tool provisioning aborted'));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(null);
    }, Math.max(1, budgetMs));
    signal?.addEventListener('abort', onAbort, { once: true });
    void lookup.then((result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    });
  });
}

function awaitHLAELookupWithSignal(
  lookup: Promise<HLAELookupResult>,
  signal: AbortSignal,
): Promise<HLAELookupResult | null> {
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve) => {
    const onAbort = (): void => {
      resolve(null);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    void lookup.then((result) => {
      signal.removeEventListener('abort', onAbort);
      resolve(result);
    });
  });
}

function startBackgroundHLAEInstall(
  options: RuntimeToolProvisioningOptions,
  activeVersion: string,
  lookup: Promise<HLAELookupResult>,
): void {
  const key = path.resolve(options.toolsDir);
  const controller = new AbortController();
  const callerSignal = options.signal;
  const abort = (): void => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  else callerSignal?.addEventListener('abort', abort, { once: true });
  const entry: BackgroundHLAEInstall = { controller, done: Promise.resolve() };
  backgroundHLAEInstalls.set(key, entry);
  const backgroundOptions: RuntimeToolProvisioningOptions = { ...options, signal: controller.signal };
  entry.done = (async (): Promise<void> => {
    try {
      const outcome = await awaitHLAELookupWithSignal(lookup, controller.signal);
      if (outcome === null || controller.signal.aborted) return;
      if (!outcome.ok) {
        options.logLine(`[tools] latest HLAE lookup failed: ${String(outcome.error)}\n`);
        return;
      }
      const candidate = outcome.candidate;
      if (!candidate) {
        options.logLine('[tools] latest HLAE release is unusable; keeping the installed HLAE\n');
        return;
      }
      if (!(compareHLAEVersions(candidate.version, activeVersion) > 0)) return;
      const executable = await provisionRuntimeTool(backgroundOptions, 'hlae', undefined, candidate);
      if (executable) {
        options.logLine(`[tools] installed HLAE ${candidate.version} in the background for the next boot\n`);
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        options.logLine(`[tools] background HLAE install failed: ${String(error)}\n`);
      }
    } finally {
      callerSignal?.removeEventListener('abort', abort);
      if (backgroundHLAEInstalls.get(key) === entry) backgroundHLAEInstalls.delete(key);
    }
  })().catch(() => {});
}

/** Converts resolved executable paths into the orchestrator's tool contract. */
function runtimeToolEnvironment(paths: RuntimeToolPaths): RuntimeToolEnvironment {
  const env: RuntimeToolEnvironment = {};
  if (paths.hlae) env.ZV_HLAE_PATH = paths.hlae;
  if (paths.ffmpeg) {
    env.ZV_FFMPEG_PATH = paths.ffmpeg;
    const ffprobe = path.join(path.dirname(paths.ffmpeg), 'ffprobe.exe');
    if (fs.existsSync(ffprobe)) env.ZV_FFPROBE_PATH = ffprobe;
  }
  if (paths.ytdlp) env.ZV_YTDLP_PATH = paths.ytdlp;
  return env;
}

/**
 * Runs the latest official HLAE when it is newer than the bundled pin. Offline,
 * the newest verified install from an earlier boot stands in for the lookup;
 * the bundled pin is the last resort, so a failed lookup never blocks capture.
 */
async function provisionHLAE(
  options: RuntimeToolProvisioningOptions,
  onStatus?: RuntimeToolStatusReporter,
): Promise<HLAEProvisionResult> {
  const pinned = RUNTIME_TOOLS.hlae;
  let candidate: RuntimeToolSpec | null = null;
  let pendingLookup: Promise<HLAELookupResult> | null = null;
  if (options.resolveLatestHLAE) {
    const lookup = startHLAELookup(options.resolveLatestHLAE, pinned, options.signal);
    const outcome = await waitForHLAELookup(
      lookup,
      options.hlaeLookupBudgetMs ?? HLAE_LOOKUP_BOOT_BUDGET_MS,
      options.signal,
    );
    if (outcome === null) {
      pendingLookup = lookup;
      options.logLine('[tools] latest HLAE lookup is slow; starting with the installed HLAE and finishing in the background\n');
      candidate = await newestInstalledHLAE(options.toolsDir, options.signal);
    } else if (!outcome.ok) {
      throwIfProvisioningAborted(options.signal);
      options.logLine(`[tools] latest HLAE lookup failed: ${String(outcome.error)}\n`);
      candidate = await newestInstalledHLAE(options.toolsDir, options.signal);
    } else {
      if (outcome.candidate) candidate = outcome.candidate;
      else options.logLine('[tools] latest HLAE release is unusable; keeping the installed HLAE\n');
      candidate ??= await newestInstalledHLAE(options.toolsDir, options.signal);
    }
  }
  throwIfProvisioningAborted(options.signal);
  if (candidate && compareHLAEVersions(candidate.version, pinned.version) > 0) {
    const executable = await provisionRuntimeTool(options, 'hlae', onStatus, candidate);
    if (executable) return { executable, activeVersion: candidate.version, pendingLookup };
    options.logLine(`[tools] HLAE ${candidate.version} unavailable; using bundled ${pinned.version}\n`);
  }
  const executable = await provisionRuntimeTool(options, 'hlae', onStatus, pinned);
  return { executable, activeVersion: pinned.version, pendingLookup };
}

/** The newest HLAE install whose files still match the marker it was installed with. */
async function newestInstalledHLAE(toolsDir: string, signal?: AbortSignal): Promise<RuntimeToolSpec | null> {
  const parent = path.join(toolsDir, 'hlae');
  let versions: string[];
  try {
    versions = fs.readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && compareHLAEVersions(entry.name, entry.name) === 0)
      .map((entry) => entry.name)
      .sort((left, right) => compareHLAEVersions(right, left));
  } catch {
    return null;
  }
  for (const version of versions) {
    throwIfProvisioningAborted(signal);
    try {
      const marker: unknown = JSON.parse(fs.readFileSync(path.join(parent, version, INSTALL_MARKER), 'utf8'));
      if (!isRecord(marker) || typeof marker.sourceSha256 !== 'string') continue;
      const spec: RuntimeToolSpec = {
        ...RUNTIME_TOOLS.hlae,
        version,
        url: '',
        sha256: marker.sourceSha256,
        treeSha256: undefined,
      };
      if (await completeInstall(path.join(parent, version), spec, null, signal)) return spec;
    } catch {
      // An unreadable marker is not a usable install.
    }
  }
  return null;
}

async function provisionRuntimeTool(
  options: RuntimeToolProvisioningOptions,
  name: RuntimeToolName,
  onStatus?: RuntimeToolStatusReporter,
  tool: RuntimeToolSpec = RUNTIME_TOOLS[name],
): Promise<string> {
  const installDir = path.join(options.toolsDir, name, tool.version);
  const executable = path.join(installDir, tool.exeRel);
  throwIfProvisioningAborted(options.signal);
  try {
    restoreInterruptedPromotion(installDir);
    cleanupStagingInstall(installDir, options.logLine);
    if (await completeInstall(installDir, tool, trustedTreeSha256(options, name, tool), options.signal)) {
      cleanupPreviousInstall(installDir, options.logLine);
      return executable;
    }
    if (requiredFilesExist(installDir, tool)) {
      options.logLine(
        `[tools] ${name} cache has no valid per-file digest manifest; replacing it from the pinned source\n`,
      );
    }
  } catch (err) {
    options.logLine(`[tools] ${name} cache inspection failed: ${String(err)}\n`);
    return '';
  }

  throwIfProvisioningAborted(options.signal);
  onStatus?.(name);
  const controller = new AbortController();
  const abortFromCaller = (): void => controller.abort();
  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeoutMs = Math.max(1, Math.min(tool.timeoutMs, options.maxInstallTimeMs ?? tool.timeoutMs));
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await installRuntimeTool(
      options,
      name,
      tool,
      installDir,
      controller.signal,
      progressReporter(name, onStatus),
    );
  } catch (err) {
    if (options.signal?.aborted) throw new Error('runtime tool provisioning aborted');
    const reason = timedOut ? `timed out after ${timeoutMs}ms` : String(err);
    options.logLine(
      `[tools] ${name} provisioning failed (feature stays unconfigured, retried next boot): ${reason}\n`,
    );
    return '';
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}

function throwIfProvisioningAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('runtime tool provisioning aborted');
}

function progressReporter(
  name: RuntimeToolName,
  onStatus?: RuntimeToolStatusReporter,
): (received: number, total: number | undefined) => void {
  let lastReportAt = 0;
  let lastPercentage = -1;

  return (received, total): void => {
    if (!onStatus) return;
    const now = Date.now();
    if (now - lastReportAt < PROGRESS_REPORT_MIN_INTERVAL_MS) return;

    if (total) {
      const percentage = Math.floor((received / total) * 100);
      if (percentage === lastPercentage) return;
      lastPercentage = percentage;
      lastReportAt = now;
      onStatus(name, `${percentage}%`);
      return;
    }

    lastReportAt = now;
    onStatus(name, `${(received / (1024 * 1024)).toFixed(0)} MB`);
  };
}

async function installRuntimeTool(
  options: RuntimeToolProvisioningOptions,
  name: RuntimeToolName,
  tool: RuntimeToolSpec,
  installDir: string,
  signal: AbortSignal,
  onProgress: (received: number, total: number | undefined) => void,
): Promise<string> {
  const stagingDir = `${installDir}.installing`;
  fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });
  const partialDownload = path.join(stagingDir, 'download.part');
  const archive = path.join(stagingDir, 'download.zip');

  try {
    const bundledArchive = name === 'hlae' && tool.version === PINNED_HLAE_TOOL.version
      ? options.bundledHLAEArchive
      : undefined;
    let digest: string;
    if (bundledArchive && fs.existsSync(bundledArchive)) {
      options.logLine(`[tools] installing ${name} ${tool.version} from bundled archive...\n`);
      digest = await copyBundledArchive(
        bundledArchive,
        partialDownload,
        signal,
        onProgress,
        options.sha256File,
      );
    } else {
      if (bundledArchive) {
        options.logLine(`[tools] bundled ${name} archive missing; falling back to verified download\n`);
      }
      if (tool.url === '') throw new Error(`no download source for ${name} ${tool.version}`);
      options.logLine(`[tools] downloading ${name} ${tool.version}...\n`);
      digest = await (options.download ?? downloadFile)(tool.url, partialDownload, { signal, onProgress });
    }
    if (digest !== tool.sha256) {
      throw new Error(`sha256 mismatch: got ${digest}, want ${tool.sha256}`);
    }

    if (tool.kind === 'exe') {
      const stagedExecutable = path.join(stagingDir, tool.exeRel);
      fs.mkdirSync(path.dirname(stagedExecutable), { recursive: true });
      fs.renameSync(partialDownload, stagedExecutable);
    } else {
      fs.renameSync(partialDownload, archive);
      await (options.extractArchive ?? expandArchive)(archive, stagingDir, signal);
      fs.rmSync(archive, { force: true });
    }

    if (!requiredFilesExist(stagingDir, tool)) {
      throw new Error(`installation is missing required files in ${stagingDir}`);
    }
    const installedTree = await sha256InstallTree(stagingDir, collectInstallFiles(stagingDir, tool), signal);
    throwIfProvisioningAborted(signal);
    const expectedTreeSha256 = trustedTreeSha256(options, name, tool);
    if (expectedTreeSha256 !== null && installedTree.sha256 !== expectedTreeSha256) {
      throw new Error(
        `installed file tree sha256 mismatch: got ${installedTree.sha256}, want ${expectedTreeSha256}`,
      );
    }
    // The marker describes the very bytes checked against the pinned tree.
    // Re-reading the entire install here only duplicates disk I/O and hashing.
    writeInstallMarker(stagingDir, tool, installedTree);
    promoteInstall(stagingDir, installDir, options.logLine);

    const executable = path.join(installDir, tool.exeRel);
    options.logLine(`[tools] installed ${executable}\n`);
    return executable;
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

async function copyBundledArchive(
  source: string,
  destination: string,
  signal: AbortSignal,
  onProgress: (received: number, total: number | undefined) => void,
  digestFile?: (filePath: string) => string,
): Promise<string> {
  throwIfProvisioningAborted(signal);
  const digest = await copyAndHash(source, destination, signal);
  throwIfProvisioningAborted(signal);
  const size = (await fs.promises.stat(destination)).size;
  onProgress(size, size);
  return digestFile ? digestFile(destination) : digest;
}

interface ObsoleteToolCleanup {
  toolsDir: string;
  tool: RuntimeToolName;
  /** The executable Studio will run; its version folder is kept. */
  executable: string;
  logLine: (text: string) => void;
}

function cleanupObsoleteToolVersions({ toolsDir, tool, executable, logLine }: ObsoleteToolCleanup): void {
  const pattern = OBSOLETE_VERSION_DIRS[tool];
  const parent = path.join(toolsDir, tool);
  const label = RUNTIME_TOOL_LABELS[tool];
  // An executable outside the tools folder (a developer override) leaves the cached pins alone.
  if (!pattern || path.dirname(path.dirname(executable)) !== parent) return;
  const active = path.basename(path.dirname(executable));
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(parent, { withFileTypes: true });
  } catch (err) {
    logLine(`[tools] could not inspect obsolete ${label} installs in ${parent}: ${String(err)}\n`);
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === active || entry.name.startsWith(`${active}.`)) continue;
    // Suffixed builds count too: a leftover 2.192.2-cliphub.1 would otherwise
    // be the HLAE the orchestrator autodetects whenever the pin fails to install.
    if (!pattern.test(entry.name)) continue;
    const obsolete = path.join(parent, entry.name);
    try {
      fs.rmSync(obsolete, { recursive: true, force: true });
      logLine(`[tools] removed obsolete ${label} ${entry.name}\n`);
    } catch (err) {
      logLine(`[tools] could not remove obsolete ${label} ${obsolete}: ${String(err)}\n`);
    }
  }
}

function requiredFilesExist(installDir: string, tool: RuntimeToolSpec): boolean {
  return tool.requiredRel.every((relativePath) => fs.existsSync(path.join(installDir, relativePath)));
}

// A null expected digest trusts the tree recorded in the marker, which was
// taken from an archive that matched the release's published sha256.
async function completeInstall(
  installDir: string,
  tool: RuntimeToolSpec,
  expectedTreeSha256: string | null,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!requiredFilesExist(installDir, tool)) return false;
  try {
    throwIfProvisioningAborted(signal);
    const markerPath = path.join(installDir, INSTALL_MARKER);
    const markerInfo = fs.lstatSync(markerPath);
    if (!markerInfo.isFile() || markerInfo.isSymbolicLink()) return false;
    const value: unknown = JSON.parse(fs.readFileSync(path.join(installDir, INSTALL_MARKER), 'utf8'));
    if (!isInstallMarker(value, tool)) return false;
    const files = collectInstallFiles(installDir, tool);
    if (files.length !== value.files.length) return false;
    const declared = new Map(value.files.map((file) => [file.path, file.sha256]));
    if (declared.size !== value.files.length || files.some((file) => !declared.has(file))) return false;
    const expected = expectedTreeSha256 ?? value.treeSha256;
    return expected !== undefined && (await sha256InstallTree(installDir, files, signal)).sha256 === expected;
  } catch {
    return false;
  }
}

function writeInstallMarker(
  installDir: string,
  tool: RuntimeToolSpec,
  tree: { sha256: string; files: RuntimeToolFileDigest[] },
): void {
  const marker: RuntimeToolInstallMarker = {
    files: tree.files,
    schemaVersion: INSTALL_MARKER_SCHEMA_VERSION,
    sourceSha256: tool.sha256,
    treeSha256: tree.sha256,
    version: tool.version,
  };
  fs.writeFileSync(
    path.join(installDir, INSTALL_MARKER),
    JSON.stringify(marker),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isInstallMarker(value: unknown, tool: RuntimeToolSpec): value is RuntimeToolInstallMarker {
  if (!isRecord(value)
    || value.schemaVersion !== INSTALL_MARKER_SCHEMA_VERSION
    || value.version !== tool.version
    || value.sourceSha256 !== tool.sha256
    || (value.treeSha256 !== undefined
      && (typeof value.treeSha256 !== 'string' || !SHA256_PATTERN.test(value.treeSha256)))
    || !Array.isArray(value.files)) return false;
  return value.files.every((file): file is RuntimeToolFileDigest =>
    isRecord(file)
    && typeof file.path === 'string'
    && isSafeManifestPath(file.path)
    && typeof file.sha256 === 'string'
    && SHA256_PATTERN.test(file.sha256));
}

function isSafeManifestPath(value: string): boolean {
  return value !== ''
    && !value.includes('\\')
    && !value.startsWith('/')
    && value.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

function collectInstallFiles(installDir: string, tool: RuntimeToolSpec): string[] {
  const runtimeWritten = new Set(tool.runtimeWrittenRel ?? []);
  const files: string[] = [];
  const visit = (directory: string, relativeDirectory: string): void => {
    const entries = fs.readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
      if (relativePath === INSTALL_MARKER || runtimeWritten.has(relativePath)) continue;
      if (entry.isSymbolicLink()) throw new Error(`runtime tool cache contains a link: ${relativePath}`);
      if (entry.isDirectory()) {
        visit(path.join(directory, entry.name), relativePath);
      } else if (entry.isFile()) {
        files.push(relativePath);
      } else {
        throw new Error(`runtime tool cache contains an unsupported entry: ${relativePath}`);
      }
    }
  };
  visit(installDir, '');
  return files;
}

async function sha256InstallFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

async function sha256InstallTree(
  installDir: string,
  files: string[],
  signal?: AbortSignal,
): Promise<{ sha256: string; files: RuntimeToolFileDigest[] }> {
  const tree = createHash('sha256');
  const digests: RuntimeToolFileDigest[] = [];
  for (const relativePath of files) {
    throwIfProvisioningAborted(signal);
    const digest = await sha256InstallFile(path.join(installDir, ...relativePath.split('/')));
    digests.push({ path: relativePath, sha256: digest });
    tree.update(relativePath, 'utf8');
    tree.update('\0', 'utf8');
    tree.update(digest, 'utf8');
    tree.update('\n', 'utf8');
  }
  return { sha256: tree.digest('hex'), files: digests };
}

function trustedTreeSha256(
  options: RuntimeToolProvisioningOptions,
  name: RuntimeToolName,
  tool: RuntimeToolSpec,
): string | null {
  if (tool.treeSha256 === undefined) return null;
  const expected = options.testOnlyTreeSha256?.[name] ?? tool.treeSha256;
  if (!SHA256_PATTERN.test(expected)) {
    throw new Error(`invalid trusted file tree sha256 for ${name}`);
  }
  return expected;
}

// Rename happens on the same volume and is the publication point: the desktop
// never observes the staging directory as a valid tool installation.
function promoteInstall(stagingDir: string, installDir: string, logLine: (text: string) => void): void {
  const previousDir = `${installDir}.previous`;
  try {
    fs.rmSync(previousDir, { recursive: true, force: true });
  } catch (err) {
    logLine(`[tools] could not remove previous install ${previousDir}: ${String(err)}\n`);
  }
  const hadPrevious = fs.existsSync(installDir);
  if (hadPrevious) fs.renameSync(installDir, previousDir);

  try {
    fs.renameSync(stagingDir, installDir);
  } catch (err) {
    if (hadPrevious && !fs.existsSync(installDir) && fs.existsSync(previousDir)) {
      fs.renameSync(previousDir, installDir);
    }
    throw err;
  }
  try {
    fs.rmSync(previousDir, { recursive: true, force: true });
  } catch (err) {
    logLine(`[tools] could not remove previous install ${previousDir}: ${String(err)}\n`);
  }
}

// A process can die between moving the old install aside and publishing the
// staged one. Restore that known path before evaluating cache validity.
function restoreInterruptedPromotion(installDir: string): void {
  const previousDir = `${installDir}.previous`;
  if (!fs.existsSync(installDir) && fs.existsSync(previousDir)) {
    fs.renameSync(previousDir, installDir);
  }
}

function cleanupPreviousInstall(installDir: string, logLine: (text: string) => void): void {
  const previousDir = `${installDir}.previous`;
  try {
    fs.rmSync(previousDir, { recursive: true, force: true });
  } catch (err) {
    logLine(`[tools] could not remove previous install ${previousDir}: ${String(err)}\n`);
  }
}

function cleanupStagingInstall(installDir: string, logLine: (text: string) => void): void {
  const stagingDir = `${installDir}.installing`;
  try {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  } catch (err) {
    logLine(`[tools] could not remove interrupted install ${stagingDir}: ${String(err)}\n`);
  }
}

/** Uses the PowerShell archive implementation shipped with supported Windows versions. */
/**
 * The environment for a Windows PowerShell child without PSModulePath, which it then rebuilds.
 * Studio started from PowerShell 7 inherits PS7's module paths, and its Expand-Archive fails under 5.1.
 */
export function windowsPowerShellEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key.toLowerCase() !== 'psmodulepath'));
}

function expandArchive(archive: string, destination: string, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error('archive extraction aborted'));

  return new Promise((resolve, reject) => {
    // Stop turns Expand-Archive's non-terminating errors into a failed exit instead of an empty folder.
    const powershell = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$ErrorActionPreference = 'Stop'; Expand-Archive -LiteralPath ${psQuote(archive)} -DestinationPath ${psQuote(destination)} -Force`,
      ],
      { windowsHide: true, env: windowsPowerShellEnv(process.env) },
    );
    let stderr = '';
    let aborted = false;
    let settled = false;
    const onAbort = (): void => {
      aborted = true;
      powershell.kill();
    };
    const finish = (err?: Error): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      if (err) {
        reject(err);
      } else {
        resolve();
      }
    };

    signal.addEventListener('abort', onAbort, { once: true });
    powershell.stderr?.on('data', (chunk: Buffer) => {
      stderr += String(chunk);
    });
    powershell.once('error', (err) => finish(err));
    powershell.once('exit', (code) => {
      if (aborted) {
        finish(new Error('archive extraction aborted'));
      } else if (code === 0) {
        finish();
      } else {
        finish(new Error(`Expand-Archive exited ${code}: ${stderr.trim()}`));
      }
    });
  });
}
