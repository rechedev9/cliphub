import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { parseArgs } from 'node:util';
import { Findings, build, killAll, log } from './lib.mjs';
import { goPhase } from './go.mjs';
import { demoPhase } from './demos.mjs';
import { apiPhase } from './api.mjs';

const { values } = parseArgs({ options: { minutes: { type: 'string', default: '60' }, only: { type: 'string', default: 'go,demos,api' }, demo: { type: 'string' }, out: { type: 'string' }, seed: { type: 'string' }, keep: { type: 'boolean' } } });
if (process.platform !== 'linux') throw new Error('this runs on Linux only: it reads /proc and signals process groups');
const minutes = Number(values.minutes);
const seed = Number(values.seed ?? Math.floor(Date.now() / 86_400_000));
if (!(minutes > 0) || !Number.isSafeInteger(seed)) throw new Error('--minutes and --seed must be numbers');
const out = path.resolve(values.out ?? path.join(os.tmpdir(), `cliphub-fuzz-${new Date().toISOString().replace(/[:.]/g, '-')}`));
const work = path.join(out, 'work');
fs.mkdirSync(work, { recursive: true });
let demo = values.demo;
if (demo && fs.statSync(demo).isDirectory()) {
  const parts = fs.readdirSync(demo).filter((name) => name.includes('.dem.zst.')).sort();
  demo = path.join(work, 'match.dem');
  fs.writeFileSync(demo, zstdDecompressSync(Buffer.concat(parts.map((name) => fs.readFileSync(path.join(values.demo, name))))));
}
const workers = Math.max(2, os.availableParallelism() - 1);
const findings = new Findings(out);
const report = { seed, minutes, demo: values.demo ?? null, phases: {}, errors: {} };
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { killAll(); process.exit(1); });

const share = { go: 0.45, demos: 0.25, api: 0.3 };
const phases = values.only.split(',');
const total = phases.reduce((sum, name) => sum + share[name], 0);
if (!(total > 0)) throw new Error(`--only takes ${Object.keys(share).join(', ')}`);
for (const name of phases) {
  try {
    if (name === 'demos' && !demo) throw new Error('no --demo: damaged demos were not tried');
    const zv = name === 'demos' ? await build('zv', work) : null;
    const binary = name === 'api' ? await build('zv-orchestrator', work) : null;
    const until = Date.now() + (minutes * 60_000 * share[name]) / total;
    log(`${name}: until ${new Date(until).toISOString().slice(11, 19)}`);
    if (name === 'go') report.phases.go = await goPhase({ findings, until, workers });
    if (name === 'demos') report.phases.demos = await demoPhase({ findings, until, workers, seed, zv, work, demo });
    if (name === 'api') report.phases.api = await apiPhase({ findings, until, workers: 16, seed, binary, work, demo });
  } catch (error) {
    report.errors[name] = String(error.stack ?? error).slice(0, 3000);
    log(`${name} stopped: ${error.message}`);
  }
}
killAll();
report.findings = [...findings.list.values()];
if (!values.keep) fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ report: path.join(out, 'report.json'), errors: report.errors, findings: report.findings.map(({ area, kind, signature, count }) => ({ area, kind, signature, count })) }, null, 2));
