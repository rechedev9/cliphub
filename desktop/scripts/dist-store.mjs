import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { goRuntimeBuildEnvironment, releaseBuildEnvironment } from './build-environment.mjs';
import { runDistributionBuildSteps } from './distribution-build.mjs';
import { readPinnedHLAETool, verifyBundledHLAE } from './hlae-bundle.mjs';

const LOCAL_PUBLISHER = 'CN=SocialProLocal';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = join(here, '..');
const repo = join(desktop, '..');
const output = join(desktop, 'dist-store');
const requireFromHere = createRequire(import.meta.url);
const electronBuilderCli = requireFromHere.resolve('electron-builder/cli.js');
const electronVersion = requireFromHere('electron/package.json').version;

if (process.argv.length > 2) {
  console.error('[dist:store] unsupported build argument');
  process.exit(1);
}

const appx = JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')).build.appx;
rmSync(output, { recursive: true, force: true });
runDistributionBuildSteps({ repo, desktop, environment: goRuntimeBuildEnvironment() });
execFileSync(process.execPath, [
  electronBuilderCli,
  '--win',
  'appx',
  `--config.directories.output=${output}`,
  `--config.electronVersion=${electronVersion}`,
], {
  cwd: desktop,
  env: releaseBuildEnvironment(),
  stdio: 'inherit',
});
const hlae = readPinnedHLAETool(desktop);
verifyBundledHLAE(join(output, 'win-unpacked', 'resources', 'hlae', hlae.archiveName), hlae);
if (appx.publisher === LOCAL_PUBLISHER) {
  console.log(`[dist:store] ${appx.identityName} is a local identity: install the package with Add-AppxPackage in developer mode; the Store needs the identity Partner Center reserves`);
}
console.log(`[dist:store] done -> ${output}`);
