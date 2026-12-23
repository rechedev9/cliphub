import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const workflowPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '.github',
  'workflows',
  'desktop-release.yml',
);
const workflow = readFileSync(workflowPath, 'utf8').replaceAll('\r\n', '\n');
const jobs = Object.fromEntries(
  workflow
    .slice(workflow.indexOf('\njobs:\n'))
    .split(/\n(?= {2}[\w-]+:\n)/)
    .slice(1)
    .map((block) => [block.trim().split(':')[0], block]),
);

test('desktop release workflow is the unsigned Windows publisher', () => {
  const required = [
    ['name: Desktop release', 'keep the single hosted pipeline name stable'],
    ['"windows-latest"', 'the installer must build on Windows for NSIS packaging'],
    ['["self-hosted","Windows","X64","cliphub-release"]', 'self-hosted runner must target Windows X64'],
    ['workflow_dispatch:', 'next unsigned cut must be triggerable manually'],
    ["- 'v*.*.*'", 'pushing a matching version tag must cut the same release'],
    ['CSC_IDENTITY_AUTO_DISCOVERY: \'false\'', 'CI must stay unsigned'],
    ['go-version-file: go.mod', 'CI must install the go.mod toolchain for the NSIS rebuild'],
    ['GOTOOLCHAIN: local', 'Windows runner must rebuild zv with the installed 1.26.10, not auto-download'],
    ['node desktop/scripts/seed-bundled-music.mjs', 'CI must fetch the gitignored Suno audio from the pinned music release'],
    ['pnpm --dir desktop run dist', 'must reuse the existing dist entrypoint'],
    ['FACEIT_API_KEY: ${{ secrets.FACEIT_API_KEY }}', 'CI must embed FACEIT in zv-orchestrator.exe'],
    ['pnpm --dir desktop run verify:dist-integrity', 'must verify SHA256SUMS.txt before publish'],
    ['ClipHub.Studio.Setup.$version.exe', 'updater reads this installer name'],
    ['SHA256SUMS.txt', 'updater verifies the installer digest'],
    ['gh release create', 'must publish a stable GitHub Release'],
    ['--latest', 'Actualizar reads releases/latest'],
  ];

  for (const [needle, why] of required) {
    assert.notEqual(workflow.indexOf(needle), -1, `${why}: missing ${needle}`);
  }

  const forbidden = [
    ['pull_request', 'self-hosted release workflow must never run on pull requests'],
    ['signtool', 'must not add Authenticode signing'],
    ['authenticode', 'must not add Authenticode signing'],
    ['electron-builder --publish', 'must not invent a second publish path'],
    ['vercel', 'Actualizar does not depend on a landing deploy'],
    ['--clobber', 'a published asset must never be overwritten'],
  ];
  for (const [needle, why] of forbidden) {
    assert.equal(workflow.toLowerCase().includes(needle), false, why);
  }

  assert.equal(
    (workflow.match(/^jobs:/gm) ?? []).length,
    1,
    'do not invent a second pipeline job map',
  );
});

test('a manual run on main builds the installer and a tag publishes it without building again', () => {
  assert.deepEqual(Object.keys(jobs), ['windows-installer', 'publish']);
  assert.ok(
    jobs['windows-installer'].includes("if: github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'"),
    'only a manual run from main may build the installer',
  );
  assert.match(jobs.publish, /^ {4}if: github\.event_name == 'push'$/m, 'a manual run must never publish');
  assert.doesNotMatch(jobs.publish, /^ {4}needs:/m, 'publish takes the installer of an earlier run');
});

test('a tag publishes only the installer rehearsed from its own commit, with CI passed on it', () => {
  const publish = jobs.publish;
  assert.ok(publish.includes('head_sha=$($env:GITHUB_SHA)'), 'both runs must belong to the tagged commit');
  assert.ok(publish.includes('branch=main&status=success'), 'both runs must have passed on main');
  assert.ok(publish.includes("Find-PassedRun 'ci.yml' 'push'"), 'the full suite of ci.yml must have passed');
  assert.ok(
    publish.includes("$rehearsal = Find-PassedRun 'desktop-release.yml' 'workflow_dispatch'"),
    'a run that a pull request started must never provide the installer',
  );
  assert.ok(publish.includes('run-id: ${{ steps.rehearsal.outputs.run_id }}'), 'the installer must come from that rehearsal');
  assert.match(publish, /sha256sum --check --strict SHA256SUMS\.txt/);
  assert.ok(
    publish.includes('repos/advancedfx/advancedfx/releases/latest'),
    'HLAE can release between the rehearsal and the tag',
  );
});

test('CI runs the full suite on every push to main, never on the self-hosted runner', () => {
  const ci = readFileSync(join(dirname(workflowPath), 'ci.yml'), 'utf8').replaceAll('\r\n', '\n');
  assert.match(ci, /^ {2}push:\n {4}branches: \[main\]$/m, 'a release looks for the CI run of its commit on main');
  assert.doesNotMatch(ci, /self-hosted|secrets\./, 'pull request code must not reach the owner PC or a secret');
  assert.doesNotMatch(ci, /go test [^\n]*-short/, 'a release relies on CI for the slow tests');
  assert.ok(ci.includes('provisionRuntimeTools'), 'the editor is tested with the FFmpeg Studio installs');
});

test('only the publish job can write releases', () => {
  assert.match(workflow, /^permissions: \{\}$/m, 'the workflow default token must have no scope');

  const build = jobs['windows-installer'];
  assert.match(build, /contents: read/, 'the build job runs third-party code with a read-only token');
  assert.doesNotMatch(build, /contents: write/);
  assert.doesNotMatch(build, /gh release/, 'the build job must not publish');

  const publish = jobs.publish;
  assert.match(publish, /environment: release/, 'publish must run inside the protected release environment');
  assert.match(publish, /contents: write/);
  assert.deepEqual(
    [...publish.matchAll(/uses:\s*([^@\s]+)@/g)].map((match) => match[1]),
    ['actions/download-artifact'],
    'publish must not check out or run project code',
  );
  assert.doesNotMatch(publish, /^\s*(?:run: )?(?:pnpm|npm|npx|node|bun|go) /m, 'publish must not run project code');
});

test('every action in the release workflow is pinned to a full commit SHA', () => {
  for (const [, ref] of workflow.matchAll(/uses:\s*(\S+)/g)) {
    assert.match(ref, /@[0-9a-f]{40}$/, `${ref} must be pinned by SHA`);
  }
});
