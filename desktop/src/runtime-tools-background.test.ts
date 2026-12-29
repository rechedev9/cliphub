import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { provisionRuntimeTools } from './runtime-tools.ts';
import { PINNED_HLAE_TOOL } from './hlae-tool.ts';
import type { HLAERelease } from './hlae-latest.ts';
import {
  LATEST_HLAE,
  extractLatestHLAE,
  fixtureTreeDigest,
  latestDownload,
  seedCompleteHLAE,
  seedOtherTools,
  withFixtureTrust,
} from './runtime-tools-test-fixtures.ts';

const HLAE_VERSION = PINNED_HLAE_TOOL.version;
const NEWER_HLAE = {
  version: '2.999.1',
  archiveName: 'hlae_2_999_1.zip',
  url: 'https://github.com/advancedfx/advancedfx/releases/download/v2.999.1/hlae_2_999_1.zip',
  sha256: 'c'.repeat(64),
};

function deferredLookup(): {
  promise: Promise<HLAERelease>;
  resolve: (release: HLAERelease) => void;
  reject: (error: Error) => void;
} {
  let resolve!: (release: HLAERelease) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<HLAERelease>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for background HLAE work');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('boots with the newest verified HLAE when the lookup exceeds the budget and installs a newer one in the background', async (t) => {
  const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-tools-'));
  t.after(() => fs.rmSync(toolsDir, { recursive: true, force: true }));
  seedOtherTools(toolsDir);
  await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: () => {},
    platform: 'win32',
    resolveLatestHLAE: async () => LATEST_HLAE,
    download: latestDownload([]),
    extractArchive: extractLatestHLAE,
  }));
  const activeDir = path.join(toolsDir, 'hlae', LATEST_HLAE.version);
  const lookup = deferredLookup();
  const downloads: string[] = [];
  const logs: string[] = [];
  const started = performance.now();

  const env = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: (line) => logs.push(line),
    platform: 'win32',
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: () => lookup.promise,
    download: latestDownload(downloads, NEWER_HLAE.sha256),
    extractArchive: extractLatestHLAE,
  }));

  const elapsed = performance.now() - started;
  assert.equal(env.ZV_HLAE_PATH, path.join(activeDir, 'HLAE.exe'));
  assert.ok(elapsed < 2_000, `boot waited ${elapsed}ms for the lookup`);
  assert.deepEqual(downloads, []);
  assert.match(logs.join(''), /latest HLAE lookup is slow/);

  lookup.resolve(NEWER_HLAE);
  const newerDir = path.join(toolsDir, 'hlae', NEWER_HLAE.version);
  const installedLog = `installed HLAE ${NEWER_HLAE.version} in the background`;
  await waitForCondition(() =>
    fs.existsSync(path.join(newerDir, '.cliphub-install.json')) && logs.some((line) => line.includes(installedLog)));
  assert.deepEqual(downloads, [NEWER_HLAE.url]);
  assert.equal(fs.existsSync(path.join(activeDir, 'HLAE.exe')), true, 'the version in use stays installed');
  const marker = JSON.parse(fs.readFileSync(path.join(newerDir, '.cliphub-install.json'), 'utf8'));
  assert.equal(marker.sourceSha256, NEWER_HLAE.sha256);
  assert.equal(marker.treeSha256, fixtureTreeDigest({ 'HLAE.exe': 'latest hlae', 'x64/AfxHookSource2.dll': 'latest hook' }));

  const next = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: () => {},
    platform: 'win32',
    resolveLatestHLAE: async () => NEWER_HLAE,
    download: async () => {
      throw new Error('the background install is already verified');
    },
  }));
  assert.equal(next.ZV_HLAE_PATH, path.join(newerDir, 'HLAE.exe'));
});

test('boots with the bundled pin when the lookup exceeds the budget and leaves the version in use untouched while installing the latest HLAE', async (t) => {
  const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-tools-'));
  t.after(() => fs.rmSync(toolsDir, { recursive: true, force: true }));
  seedOtherTools(toolsDir);
  seedCompleteHLAE(toolsDir);
  const pinDir = path.join(toolsDir, 'hlae', HLAE_VERSION);
  const lookup = deferredLookup();
  const downloads: string[] = [];
  const logs: string[] = [];

  const env = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: (line) => logs.push(line),
    platform: 'win32',
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: () => lookup.promise,
    download: latestDownload(downloads),
    extractArchive: extractLatestHLAE,
  }));

  assert.equal(env.ZV_HLAE_PATH, path.join(pinDir, 'HLAE.exe'));
  assert.deepEqual(downloads, []);
  assert.match(logs.join(''), /latest HLAE lookup is slow/);
  const beforeMarker = fs.readFileSync(path.join(pinDir, '.cliphub-install.json'), 'utf8');
  fs.mkdirSync(path.join(pinDir, 'ffmpeg'), { recursive: true });
  fs.writeFileSync(path.join(pinDir, 'ffmpeg', 'ffmpeg.ini'), '[Ffmpeg]\n');

  lookup.resolve(LATEST_HLAE);
  const latestDir = path.join(toolsDir, 'hlae', LATEST_HLAE.version);
  await waitForCondition(() => fs.existsSync(path.join(latestDir, '.cliphub-install.json')));
  assert.equal(fs.existsSync(pinDir), true, 'the background install must not remove or clean up the active version');
  assert.equal(fs.readFileSync(path.join(pinDir, '.cliphub-install.json'), 'utf8'), beforeMarker);
  assert.equal(fs.existsSync(path.join(pinDir, 'HLAE.exe')), true);
  assert.equal(fs.existsSync(path.join(pinDir, 'ffmpeg', 'ffmpeg.ini')), true);
  assert.deepEqual(downloads, [LATEST_HLAE.url]);

  const nextController = new AbortController();
  const nextEnv = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: () => {},
    platform: 'win32',
    signal: nextController.signal,
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: (signal) => new Promise<HLAERelease>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }),
    download: async () => {
      throw new Error('the background install must be reused on the next boot');
    },
  }));
  assert.equal(nextEnv.ZV_HLAE_PATH, path.join(latestDir, 'HLAE.exe'));
  assert.equal(fs.existsSync(pinDir), false, 'the next boot removes the obsolete pin');
  nextController.abort();
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test('a lookup failure after the boot budget leaves the active HLAE and starts no install', async (t) => {
  const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-tools-'));
  t.after(() => fs.rmSync(toolsDir, { recursive: true, force: true }));
  seedOtherTools(toolsDir);
  seedCompleteHLAE(toolsDir);
  const lookup = deferredLookup();
  const downloads: string[] = [];
  const logs: string[] = [];

  const env = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: (line) => logs.push(line),
    platform: 'win32',
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: () => lookup.promise,
    download: latestDownload(downloads),
    extractArchive: extractLatestHLAE,
  }));

  assert.equal(env.ZV_HLAE_PATH, path.join(toolsDir, 'hlae', HLAE_VERSION, 'HLAE.exe'));
  lookup.reject(new Error('getaddrinfo ENOTFOUND api.github.com'));
  await waitForCondition(() => logs.some((line) => line.includes('latest HLAE lookup failed')));
  assert.deepEqual(downloads, []);
  assert.equal(fs.existsSync(path.join(toolsDir, 'hlae', LATEST_HLAE.version)), false);
});

test('cancelling the boot attempt stops a pending background HLAE install', async (t) => {
  const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-tools-'));
  t.after(() => fs.rmSync(toolsDir, { recursive: true, force: true }));
  seedOtherTools(toolsDir);
  seedCompleteHLAE(toolsDir);
  const controller = new AbortController();
  const lookup = deferredLookup();
  const downloads: string[] = [];

  const env = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: () => {},
    platform: 'win32',
    signal: controller.signal,
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: () => lookup.promise,
    download: latestDownload(downloads),
    extractArchive: extractLatestHLAE,
  }));

  assert.equal(env.ZV_HLAE_PATH, path.join(toolsDir, 'hlae', HLAE_VERSION, 'HLAE.exe'));
  controller.abort();
  lookup.resolve(LATEST_HLAE);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(downloads, []);
  assert.equal(fs.existsSync(path.join(toolsDir, 'hlae', LATEST_HLAE.version)), false);
});

test('cancelling the boot attempt aborts an in-flight background HLAE download and cleans its staging directory', async (t) => {
  const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-tools-'));
  t.after(() => fs.rmSync(toolsDir, { recursive: true, force: true }));
  seedOtherTools(toolsDir);
  seedCompleteHLAE(toolsDir);
  const controller = new AbortController();
  const lookup = deferredLookup();
  let markDownloadStarted!: () => void;
  const downloadStarted = new Promise<void>((resolve) => {
    markDownloadStarted = resolve;
  });
  const logs: string[] = [];

  const env = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: (line) => logs.push(line),
    platform: 'win32',
    signal: controller.signal,
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: () => lookup.promise,
    download: async (_url, destination, { signal } = {}) => {
      fs.writeFileSync(destination, 'partial');
      markDownloadStarted();
      return new Promise<string>((_resolve, reject) => {
        const abort = (): void => reject(new Error('download aborted'));
        if (signal?.aborted) abort();
        else signal?.addEventListener('abort', abort, { once: true });
      });
    },
    extractArchive: extractLatestHLAE,
  }));

  assert.equal(env.ZV_HLAE_PATH, path.join(toolsDir, 'hlae', HLAE_VERSION, 'HLAE.exe'));
  lookup.resolve(LATEST_HLAE);
  await downloadStarted;
  const latestDir = path.join(toolsDir, 'hlae', LATEST_HLAE.version);
  const stagingDir = `${latestDir}.installing`;
  assert.equal(fs.existsSync(stagingDir), true);
  controller.abort();
  await waitForCondition(() => !fs.existsSync(stagingDir) && !fs.existsSync(latestDir));
  assert.equal(fs.existsSync(path.join(latestDir, '.cliphub-install.json')), false);
  assert.doesNotMatch(logs.join(''), /in the background for the next boot/);
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test('a boot retry waits for the cancelled background HLAE install instead of racing its staging directory', async (t) => {
  const toolsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-tools-'));
  t.after(() => fs.rmSync(toolsDir, { recursive: true, force: true }));
  seedOtherTools(toolsDir);
  seedCompleteHLAE(toolsDir);
  const firstController = new AbortController();
  const lookup = deferredLookup();
  let markFirstDownloadStarted!: () => void;
  const firstDownloadStarted = new Promise<void>((resolve) => {
    markFirstDownloadStarted = resolve;
  });
  let rejectFirstDownload!: (error: Error) => void;
  let firstDownloadSettled = false;
  const downloads: string[] = [];

  const env = await provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: () => {},
    platform: 'win32',
    signal: firstController.signal,
    hlaeLookupBudgetMs: 25,
    resolveLatestHLAE: () => lookup.promise,
    download: async (url, destination) => {
      downloads.push(`first:${url}`);
      fs.writeFileSync(destination, 'stale partial');
      markFirstDownloadStarted();
      return new Promise<string>((_resolve, reject) => {
        rejectFirstDownload = (error: Error) => {
          firstDownloadSettled = true;
          reject(error);
        };
      });
    },
    extractArchive: extractLatestHLAE,
  }));

  assert.equal(env.ZV_HLAE_PATH, path.join(toolsDir, 'hlae', HLAE_VERSION, 'HLAE.exe'));
  lookup.resolve(LATEST_HLAE);
  await firstDownloadStarted;
  firstController.abort();

  let secondLookupStarted = false;
  let secondDownloadStarted = false;
  let secondStartedBeforeFirstSettled = false;
  const secondProvisioning = provisionRuntimeTools(withFixtureTrust({
    toolsDir,
    logLine: () => {},
    platform: 'win32',
    resolveLatestHLAE: async () => {
      secondLookupStarted = true;
      if (!firstDownloadSettled) secondStartedBeforeFirstSettled = true;
      return LATEST_HLAE;
    },
    download: async (url, destination) => {
      secondDownloadStarted = true;
      if (!firstDownloadSettled) secondStartedBeforeFirstSettled = true;
      downloads.push(`second:${url}`);
      fs.writeFileSync(destination, 'fresh archive');
      return LATEST_HLAE.sha256;
    },
    extractArchive: extractLatestHLAE,
  }));
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(secondLookupStarted, false, 'the retry must not start its lookup while the cancelled background install is still settling');
    assert.equal(secondDownloadStarted, false, 'the retry must not start its download while the cancelled background install is still settling');
  } finally {
    rejectFirstDownload(new Error('download aborted'));
    await secondProvisioning.catch(() => {});
  }
  const secondEnv = await secondProvisioning;

  assert.equal(secondStartedBeforeFirstSettled, false);
  assert.equal(secondLookupStarted, true);
  assert.equal(secondDownloadStarted, true);
  const latestDir = path.join(toolsDir, 'hlae', LATEST_HLAE.version);
  assert.equal(secondEnv.ZV_HLAE_PATH, path.join(latestDir, 'HLAE.exe'));
  assert.deepEqual(downloads, [`first:${LATEST_HLAE.url}`, `second:${LATEST_HLAE.url}`]);
  assert.equal(fs.existsSync(`${latestDir}.installing`), false);
  const marker = JSON.parse(fs.readFileSync(path.join(latestDir, '.cliphub-install.json'), 'utf8'));
  assert.equal(marker.treeSha256, fixtureTreeDigest({ 'HLAE.exe': 'latest hlae', 'x64/AfxHookSource2.dll': 'latest hook' }));
});
