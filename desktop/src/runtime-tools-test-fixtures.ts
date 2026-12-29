import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PINNED_HLAE_TOOL } from './hlae-tool.ts';
import type { RuntimeToolName, RuntimeToolProvisioningOptions } from './runtime-tools.ts';

const HLAE_VERSION = PINNED_HLAE_TOOL.version;

export const LATEST_HLAE = {
  version: '2.999.0',
  archiveName: 'hlae_2_999_0.zip',
  url: 'https://github.com/advancedfx/advancedfx/releases/download/v2.999.0/hlae_2_999_0.zip',
  sha256: 'a'.repeat(64),
};

export function seedOtherTools(toolsDir: string): void {
  seedCompleteFFmpeg(toolsDir);
  seedCompleteYtdlp(toolsDir);
}

export function latestDownload(downloads: string[], digest = LATEST_HLAE.sha256): RuntimeToolProvisioningOptions['download'] {
  return async (url, destination) => {
    downloads.push(url);
    fs.writeFileSync(destination, 'latest archive');
    return digest;
  };
}

export async function extractLatestHLAE(_archive: string, destination: string): Promise<void> {
  fs.writeFileSync(path.join(destination, 'HLAE.exe'), 'latest hlae');
  fs.mkdirSync(path.join(destination, 'x64'), { recursive: true });
  fs.writeFileSync(path.join(destination, 'x64', 'AfxHookSource2.dll'), 'latest hook');
}

export function digestFor(url: string): string {
  if (url.includes('advancedfx')) {
    return PINNED_HLAE_TOOL.sha256;
  }
  if (url.includes('ffmpeg-n8.1-win64-gpl-shared')) {
    return 'c22260c1b2d5f2e499e5bb9c5ab32224ff6bf3da79beb7543a955b4b31a4c03c';
  }
  return 'f5389d3698ecde4ef06f4e6b1ce0294fe9ac1396228c8990b8d3416d6d177a7d';
}

export function seedLegacyHLAE(toolsDir: string): void {
  const executable = path.join(toolsDir, 'hlae', HLAE_VERSION, 'HLAE.exe');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, 'cached');
}

export function seedCompleteHLAE(toolsDir: string): void {
  seedLegacyHLAE(toolsDir);
  writeCompleteMarker(path.join(toolsDir, 'hlae', HLAE_VERSION), 'hlae');
}

export function seedLegacyFFmpeg(toolsDir: string): void {
  const binDir = path.join(
    toolsDir,
    'ffmpeg',
    'n8.1.2-30-g45f1910444-20260723',
    'ffmpeg-n8.1-latest-win64-gpl-shared-8.1',
    'bin',
  );
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, 'ffmpeg.exe'), 'cached');
  fs.writeFileSync(path.join(binDir, 'ffprobe.exe'), 'cached');
}

export function seedCompleteFFmpeg(toolsDir: string): void {
  seedLegacyFFmpeg(toolsDir);
  writeCompleteMarker(path.join(toolsDir, 'ffmpeg', 'n8.1.2-30-g45f1910444-20260723'), 'ffmpeg');
}

export function seedLegacyYtdlp(toolsDir: string): void {
  const executable = path.join(toolsDir, 'ytdlp', '2026.10.26', 'yt-dlp.exe');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, 'cached');
}

export function seedCompleteYtdlp(toolsDir: string): void {
  seedLegacyYtdlp(toolsDir);
  writeCompleteMarker(path.join(toolsDir, 'ytdlp', '2026.10.26'), 'ytdlp');
}

const MARKERS = {
  hlae: {
    version: HLAE_VERSION,
    sha256: PINNED_HLAE_TOOL.sha256,
  },
  ffmpeg: {
    version: 'n8.1.2-30-g45f1910444-20260723',
    sha256: 'c22260c1b2d5f2e499e5bb9c5ab32224ff6bf3da79beb7543a955b4b31a4c03c',
  },
  ytdlp: {
    version: '2026.10.26',
    sha256: 'f5389d3698ecde4ef06f4e6b1ce0294fe9ac1396228c8990b8d3416d6d177a7d',
  },
} as const;

export function writeCompleteMarker(installDir: string, name: keyof typeof MARKERS): void {
  const files = collectFixtureFiles(installDir).map((relativePath) => ({
    path: relativePath,
    sha256: createFixtureDigest(path.join(installDir, ...relativePath.split('/'))),
  }));
  fs.writeFileSync(path.join(installDir, '.cliphub-install.json'), JSON.stringify({
    files,
    schemaVersion: 2,
    sourceSha256: MARKERS[name].sha256,
    version: MARKERS[name].version,
  }));
}

function collectFixtureFiles(directory: string, relativeDirectory = ''): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '.cliphub-install.json') continue;
    const relativePath = relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...collectFixtureFiles(path.join(directory, entry.name), relativePath));
    } else if (entry.isFile()) {
      files.push(relativePath);
    }
  }
  return files.sort();
}

export function createFixtureDigest(filePath: string): string {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function withFixtureTrust(
  options: RuntimeToolProvisioningOptions,
  overrides: Partial<Record<RuntimeToolName, string>> = {},
): RuntimeToolProvisioningOptions {
  return {
    ...options,
    testOnlyTreeSha256: {
      ...fixtureTreeSha256(options.toolsDir),
      ...overrides,
    },
  };
}

export function fixtureTreeSha256(toolsDir: string): Partial<Record<RuntimeToolName, string>> {
  const directories: Record<RuntimeToolName, string> = {
    hlae: path.join(toolsDir, 'hlae', HLAE_VERSION),
    ffmpeg: path.join(toolsDir, 'ffmpeg', 'n8.1.2-30-g45f1910444-20260723'),
    ytdlp: path.join(toolsDir, 'ytdlp', '2026.10.26'),
  };
  const result: Partial<Record<RuntimeToolName, string>> = {};
  for (const [name, directory] of Object.entries(directories) as [RuntimeToolName, string][]) {
    if (!fs.existsSync(directory)) continue;
    const entries = Object.fromEntries(
      collectFixtureFiles(directory).map((relativePath) => [
        relativePath,
        fs.readFileSync(path.join(directory, ...relativePath.split('/'))),
      ]),
    );
    result[name] = fixtureTreeDigest(entries);
  }
  return result;
}

export function fixtureTreeDigest(entries: Record<string, string | Buffer>): string {
  const tree = createHash('sha256');
  for (const relativePath of Object.keys(entries).sort((left, right) => left.localeCompare(right))) {
    const digest = createHash('sha256').update(entries[relativePath]).digest('hex');
    tree.update(relativePath, 'utf8');
    tree.update('\0', 'utf8');
    tree.update(digest, 'utf8');
    tree.update('\n', 'utf8');
  }
  return tree.digest('hex');
}
