import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO, crashSignature, log, run } from './lib.mjs';

function targets() {
  const found = [];
  for (const root of ['internal', 'cmd', 'services']) {
    for (const entry of fs.readdirSync(path.join(REPO, root), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('_test.go')) continue;
      const source = fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8');
      for (const match of source.matchAll(/^func (Fuzz\w+)\(/gm)) found.push({ name: match[1], dir: entry.parentPath, pkg: `./${path.relative(REPO, entry.parentPath)}` });
    }
  }
  return found;
}

export async function goPhase({ findings, until, workers }) {
  const list = targets();
  const report = [];
  for (const [i, target] of list.entries()) {
    const seconds = Math.floor((until - Date.now()) / 1000 / (list.length - i)) - 8;
    const name = `${target.pkg} ${target.name}`;
    if (seconds < 10) { report.push({ target: name, result: 'skipped, no time left' }); continue; }
    log(`go: ${name} for ${seconds} s`);
    const corpus = path.join(target.dir, 'testdata', 'fuzz', target.name);
    const before = new Set(fs.existsSync(corpus) ? fs.readdirSync(corpus) : []);
    const result = await run('go', ['test', target.pkg, '-run', '^$', '-fuzz', `^${target.name}$`, '-fuzztime', `${seconds}s`, '-parallel', String(workers)], { cwd: REPO, timeout: (seconds + 240) * 1000 });
    const execs = Number([...result.out.matchAll(/execs: (\d+)/g)].at(-1)?.[1] ?? 0);
    report.push({ target: name, execs, result: result.timedOut ? 'hung' : result.code === 0 ? 'ok' : 'failed' });
    if (result.code === 0 && !result.timedOut) continue;
    if (/\[(build|setup) failed\]/.test(result.out)) throw new Error(`${target.pkg} does not build: ${result.out.slice(-1500)}`);
    const added = fs.existsSync(corpus) ? fs.readdirSync(corpus).filter((file) => !before.has(file)) : [];
    const message = /_test\.go:\d+: ([^\n]+)/.exec(result.out)?.[1]?.replace(/\d+/g, 'N');
    const signature = crashSignature(result.out) ?? (result.timedOut ? 'never ends' : message ?? 'failed with no message');
    findings.add('go', target.name, signature, result.out.slice(-6000), added[0] && { path: path.join(corpus, added[0]), ext: '.fuzz.txt' });
    for (const file of added) fs.rmSync(path.join(corpus, file));
  }
  return report;
}
