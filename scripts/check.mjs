#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const budgetMs = 30_000;
const slowDesktopTests = [
  "src/data-folder-runtime.test.ts",
  "src/data-folder.test.ts",
  "scripts/atomic-publication.test.mjs",
  "scripts/build-publication.test.mjs",
  "scripts/smoke-launch-contract.test.mjs",
  "scripts/local-process-job.test.mjs",
];
const packages = workspacePackages();

function workspacePackages() {
  const manifest = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8").replaceAll("\r\n", "\n");
  const block = /^packages:\n((?:[ \t]+-.*\n)+)/m.exec(manifest)?.[1] ?? "";
  const dirs = [...block.matchAll(/-\s*["']?([^"'\n]+?)["']?\s*$/gm)].map((match) => match[1]);
  if (dirs.length === 0 || dirs.some((dir) => dir.includes("*"))) {
    throw new Error("scripts/check.mjs: list each package of pnpm-workspace.yaml without globs");
  }
  return dirs;
}

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
}

function mergeBase() {
  try {
    return git("merge-base", "HEAD", "origin/main")[0];
  } catch {
    console.log("origin/main is unavailable: only uncommitted Go changes are tested. Run git fetch origin.");
    return "HEAD";
  }
}

function changedGoPackages() {
  const files = [
    ...git("diff", "--name-only", mergeBase()),
    ...git("ls-files", "--others", "--exclude-standard"),
  ];
  const dirs = new Set(files.filter((file) => file.endsWith(".go")).map((file) => posix.dirname(file)));
  const known = new Set(git("ls-files", "--cached", "--others", "--exclude-standard", "*.go").map((file) => posix.dirname(file)));
  return [...dirs].filter((dir) => known.has(dir) && !dir.includes("testdata")).map((dir) => `./${dir}`);
}

function pnpm(dir, script) {
  return { name: `${dir} ${script}`, command: `pnpm --dir ${dir} run ${script}` };
}

function desktopFastTests() {
  const tests = git("ls-files", "--cached", "--others", "--exclude-standard", "desktop/src/*.test.ts", "desktop/src/*.test.mjs", "desktop/scripts/*.test.mjs")
    .map((file) => file.slice("desktop/".length))
    .filter((file) => !slowDesktopTests.includes(file));
  return [".ts", ".mjs"].map((extension) => ({
    name: `desktop test:unit (${extension.slice(1)})`,
    command: `node --no-warnings --test --test-concurrency=${extension === ".mjs" ? 1 : 8} --test-reporter=dot ${tests.filter((file) => file.endsWith(extension)).join(" ")}`,
    cwd: "desktop",
  }));
}

function chains() {
  const result = [];
  for (const dir of packages) {
    if (dir === "landing") {
      result.push([pnpm(dir, "test:unit"), pnpm(dir, "typecheck")], [pnpm(dir, "lint")]);
      continue;
    }
    result.push([pnpm(dir, "typecheck")], [pnpm(dir, "lint")]);
    if (dir === "desktop") result.push(...desktopFastTests().map((step) => [step]));
    else result.push([pnpm(dir, "test:unit")]);
  }
  const goPackages = changedGoPackages();
  result.push(
    [{ name: "capturelab", command: 'node --test "scripts/capturelab/*.test.mjs"' }],
    [{ name: "go vet", command: "go vet ./..." }],
    [{ name: "zv check", command: "go run ./cmd/zv check" }],
    [{ name: "go guards", command: 'go test ./cmd/zv -run "TestGoFileLength|TestNoComments|TestCommentBaselinesOnlyShrink" -count=1' }],
  );
  if (goPackages.length > 0) {
    result.push([{ name: `go test -short (${goPackages.length} changed)`, command: `go test -short ${goPackages.join(" ")}` }]);
  }
  return result;
}

const running = new Set();
const pending = new Set();
const failed = [];
const started = Date.now();
let expired = false;

function killTree(child) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  child.stdout.destroy();
  child.stderr.destroy();
}

function run(step) {
  return new Promise((resolve) => {
    const child = spawn(step.command, {
      cwd: join(root, step.cwd ?? "."),
      shell: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    running.add(child);
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => {
      running.delete(child);
      if (expired) {
        const tail = output.trimEnd().split("\n").slice(-20).join("\n");
        if (tail) console.log(`\n--- ${step.name} (cut at the limit)\n${tail}`);
        return resolve(false);
      }
      pending.delete(step.name);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`${code === 0 ? "PASS" : "FAIL"} ${step.name} (${seconds}s)`);
      if (code !== 0) failed.push({ name: step.name, output });
      resolve(code === 0);
    });
  });
}

async function runChain(steps) {
  for (const step of steps) if (expired || !(await run(step))) return;
}

const all = chains();
for (const step of all.flat()) pending.add(step.name);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    for (const child of running) killTree(child);
    process.exit(130);
  });
}
const timer = setTimeout(() => {
  expired = true;
  for (const child of running) killTree(child);
}, budgetMs);
await Promise.all(all.map(runChain));
clearTimeout(timer);

for (const { name, output } of failed) console.error(`\n--- ${name}\n${output.trimEnd().split("\n").slice(-60).join("\n")}`);
const skipped = expired ? [...pending] : [];
if (skipped.length > 0) console.log(`\nNOT CHECKED within ${budgetMs / 1000}s, left to CI: ${skipped.join(", ")}`);
console.log(`\nNOT CHECKED here, CI only: full Go suite, web builds, ${slowDesktopTests.map((file) => `desktop/${file}`).join(", ")}`);
const verdict = failed.length > 0 ? "FAILED" : skipped.length > 0 ? `INCOMPLETE (${skipped.length} left to CI)` : "OK";
console.log(`\n${verdict} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
process.exitCode = failed.length === 0 ? 0 : 1;
