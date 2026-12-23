#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from "node:child_process";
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
const packages = ["web", "desktop", "landing", "mcp-apps", "tools/hltv-harvester", "content"];

function git(...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
}

function changedGoPackages() {
  const [base] = git("merge-base", "HEAD", "origin/main");
  const files = [
    ...git("diff", "--name-only", base),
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
  const tests = git("ls-files", "desktop/src/*.test.ts", "desktop/src/*.test.mjs", "desktop/scripts/*.test.mjs")
    .map((file) => file.slice("desktop/".length))
    .filter((file) => !slowDesktopTests.includes(file));
  return [".ts", ".mjs"].map((extension) => ({
    name: `desktop test:unit (${extension.slice(1)})`,
    command: `node --no-warnings --test --test-reporter=dot ${tests.filter((file) => file.endsWith(extension)).join(" ")}`,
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
  else process.kill(-child.pid, "SIGKILL");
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
      if (expired) return resolve(false);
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
const timer = setTimeout(() => {
  expired = true;
  for (const child of running) killTree(child);
}, budgetMs);
await Promise.all(all.map(runChain));
clearTimeout(timer);

for (const { name, output } of failed) console.error(`\n--- ${name}\n${output.trimEnd().split("\n").slice(-60).join("\n")}`);
const skipped = expired ? [...pending] : [];
if (skipped.length > 0) console.log(`\nNOT CHECKED within ${budgetMs / 1000}s, left to CI: ${skipped.join(", ")}`);
console.log(`\n${failed.length === 0 ? "OK" : "FAILED"} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
process.exitCode = failed.length === 0 ? 0 : 1;
