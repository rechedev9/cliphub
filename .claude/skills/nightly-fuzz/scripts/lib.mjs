import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const log = (text) => console.error(`[${new Date().toISOString().slice(11, 19)}] ${text}`);

export function rng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  return { next, int, pick: (list) => list[int(list.length)], chance: (p) => next() < p };
}

const alive = new Set();

export function start(command, args, options) {
  const child = spawn(command, args, { detached: true, ...options });
  alive.add(child);
  child.on('exit', () => alive.delete(child));
  child.on('error', () => alive.delete(child));
  return child;
}

export function killTree(child) {
  if (!child?.pid || child.exitCode !== null) return;
  try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

export function killAll() {
  for (const child of [...alive]) killTree(child);
}

export function residentMB(pid) {
  try { return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch { return 0; }
}

export async function run(command, args, { timeout, maxMB, ...options } = {}) {
  const child = start(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
  let out = '';
  const add = (chunk) => { out += chunk; if (out.length > 4e6) out = out.slice(0, 1e6) + out.slice(-2e6); };
  child.stdout.on('data', add);
  child.stderr.on('data', add);
  let timedOut = false;
  let tooBig = false;
  const timer = timeout && setTimeout(() => { timedOut = true; killTree(child); }, timeout);
  const watch = maxMB && setInterval(() => { if (residentMB(child.pid) > maxMB) { tooBig = true; killTree(child); } }, 250);
  const code = await new Promise((resolve) => {
    child.on('close', resolve);
    child.on('error', (error) => { out += String(error); resolve(-1); });
  });
  clearTimeout(timer);
  clearInterval(watch);
  return { code, out, timedOut, tooBig };
}

export async function build(name, dir) {
  const out = path.join(dir, name);
  const result = await run('go', ['build', '-o', out, `./cmd/${name}`], { cwd: REPO, timeout: 900_000 });
  if (result.code !== 0) throw new Error(`go build ${name}: ${result.out.slice(-2000)}`);
  return out;
}

export function crashSignature(text) {
  const head = /(?:^|\n|: )(panic: [^\n]*|fatal error: [^\n]*|http: panic serving [^\n]*)/.exec(text)?.[1] ?? /[^\n]*panic[^\n]*/.exec(text)?.[0];
  if (!head) return null;
  const frames = [...text.slice(text.indexOf(head)).matchAll(/\n\s*(github\.com\/rechedev9\/(?:cliphub|demo-parser-rsn)[^\n]*)\(/g)].map((m) => m[1]);
  const frame = frames.find((f) => !/demosafe\.Recover|demozstd\.\(\*reader\)|traceHTTP|[mM]iddleware/.test(f)) ?? 'no frame of ours';
  const stable = head.replace(/serving \S+:/, 'serving').replace(/0x[0-9a-f]+/g, 'N').replace(/\d+/g, 'N').trim();
  return `${stable.slice(0, 180)} @ ${frame.replace(/^github\.com\/rechedev9\//, '').slice(0, 140)}`;
}

export class Findings {
  constructor(dir) {
    this.dir = dir;
    this.list = new Map();
  }

  add(area, kind, signature, detail, input) {
    const key = `${area}|${kind}|${signature}`;
    const seen = this.list.get(key);
    if (seen) { seen.count += 1; return; }
    const item = { area, kind, signature, count: 1, detail: String(detail ?? '').slice(0, 6000) };
    if (input) {
      item.input = path.join(this.dir, `${String(this.list.size + 1).padStart(3, '0')}-${area}-${kind}${input.ext}`);
      if (input.path) fs.copyFileSync(input.path, item.input);
      else fs.writeFileSync(item.input, input.data);
    }
    this.list.set(key, item);
    log(`FINDING ${area} ${kind}: ${signature}`);
  }
}
