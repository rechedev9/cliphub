import * as fs from 'node:fs';
import * as path from 'node:path';
import { crashSignature, log, rng, run } from './lib.mjs';

const uvarint = (n) => { const b = []; let v = BigInt.asUintN(64, BigInt(n)); while (v > 127n) { b.push(Number(v & 127n) | 128); v >>= 7n; } b.push(Number(v)); return Buffer.from(b); };
function readVarint(b, p) { let v = 0n; let s = 0n; for (let i = 0; i < 10; i += 1) { const x = b[p + i]; if (x === undefined) return null; v |= BigInt(x & 127) << s; if (x < 128) return [Number(v), p + i + 1]; s += 7n; } return null; }

export function frames(buf) {
  const out = []; let p = 16;
  while (p < buf.length) {
    const a = readVarint(buf, p); const b = a && readVarint(buf, a[1]); const c = b && readVarint(buf, b[1]);
    if (!c || c[1] + c[0] > buf.length) break;
    out.push({ cmd: a[0], tick: b[0], data: buf.subarray(c[1], c[1] + c[0]) });
    p = c[1] + c[0];
  }
  return out;
}

export function unsnappy(b) {
  const h = readVarint(b, 0); const out = Buffer.alloc(h[0]); let [, p] = h; let o = 0;
  while (p < b.length) {
    const t = b[p]; p += 1; let len; let off;
    if ((t & 3) === 0) { len = t >> 2; if (len > 59) { const n = len - 59; len = b.readUIntLE(p, n); p += n; } len += 1; b.copy(out, o, p, p + len); p += len; o += len; continue; }
    if ((t & 3) === 1) { len = ((t >> 2) & 7) + 4; off = ((t >> 5) << 8) | b[p]; p += 1; } else if ((t & 3) === 2) { len = (t >> 2) + 1; off = b.readUInt16LE(p); p += 2; } else { len = (t >> 2) + 1; off = b.readUInt32LE(p); p += 4; }
    for (let i = 0; i < len; i += 1) { out[o] = out[o - off]; o += 1; }
  }
  return out;
}

const encode = (f) => Buffer.concat([uvarint(f.cmd), uvarint(f.tick), uvarint(f.size ?? f.data.length), f.data]);
const EXTREME = [0, 1, 127, 128, 255, 65535, 2147483647, 4294967295, -1];

function damage(r, src) {
  const b = Buffer.from(src);
  if (!b.length) return Buffer.from([r.int(256)]);
  const kind = r.int(6);
  if (kind === 0) for (let i = 0, n = 1 + r.int(8); i < n; i += 1) b[r.int(b.length)] ^= 1 << r.int(8);
  if (kind === 1) for (let i = 0, n = 1 + r.int(8); i < n; i += 1) b[r.int(b.length)] = r.int(256);
  if (kind === 2) return b.subarray(0, r.int(b.length));
  if (kind === 3) { const at = r.int(b.length); return Buffer.concat([b.subarray(0, at), uvarint(r.pick(EXTREME)), b.subarray(at)]); }
  if (kind === 4) { const at = r.int(b.length); const n = Math.min(b.length - at, 1 + r.int(32)); b.fill(r.pick([0, 255, 128]), at, at + n); }
  if (kind === 5) { const at = r.int(b.length); const n = 1 + r.int(64); return Buffer.concat([b.subarray(0, at), b.subarray(Math.min(b.length, at + n))]); }
  return b;
}

function damagePacket(r, message) {
  const length = message[0] === 0x1a && readVarint(message, 1);
  if (!length || length[1] + length[0] !== message.length) return damage(r, message);
  const inner = damage(r, message.subarray(length[1]));
  return Buffer.concat([Buffer.from([0x1a]), uvarint(inner.length), inner]);
}

export function mutate(r, buf, list) {
  const steps = [];
  if (r.chance(0.06)) { steps.push('loose bytes'); const b = Buffer.from(buf); for (let i = 0, n = 1 + r.int(20); i < n; i += 1) b[r.int(r.chance(0.5) ? 4096 : b.length)] = r.int(256); return { data: b, steps }; }
  const keep = r.chance(0.25) ? list.length : Math.min(list.length, 60 + r.int(3000));
  const out = list.slice(0, keep);
  for (let i = 0, n = 1 + r.int(5); i < n; i += 1) {
    const at = r.chance(0.35) ? r.int(Math.min(out.length, 25)) : r.int(out.length);
    const f = { ...out[at] };
    const op = r.int(12);
    if (op < 7) { let d = f.data; if (f.cmd & 64) { try { d = unsnappy(d); f.cmd &= ~64; } catch { steps.push('left compressed'); } } f.data = r.chance(0.8) ? damagePacket(r, d) : damage(r, d); steps.push(`damage frame ${at} cmd ${f.cmd}`); out[at] = f; }
    if (op === 7) { out.splice(at, 1 + r.int(5)); steps.push(`drop frames from ${at}`); if (!out.length) out.push(f); }
    if (op === 8) { out.splice(at, 0, ...out.slice(at, at + 1 + r.int(4))); steps.push(`repeat frames from ${at}`); }
    if (op === 9) { const to = r.int(out.length); [out[at], out[to]] = [out[to], out[at]]; steps.push(`swap ${at} and ${to}`); }
    if (op === 10) { f.tick = r.pick(EXTREME); out[at] = f; steps.push(`tick ${f.tick} at ${at}`); }
    if (op === 11) { if (r.chance(0.5)) f.cmd = r.int(24); else f.size = r.pick(EXTREME); out[at] = f; steps.push(`header of ${at}: cmd ${f.cmd} size ${f.size ?? 'real'}`); }
  }
  return { data: Buffer.concat([buf.subarray(0, 16), ...out.map(encode)]), steps };
}

export async function demoPhase({ findings, until, workers, seed, zv, work, demo }) {
  const buffer = fs.readFileSync(demo);
  const list = frames(buffer);
  if (list.length < 100) throw new Error(`${demo} is not a readable CS2 demo`);
  const report = { demo: path.basename(demo), frames: list.length, runs: 0, read: 0, refused: 0, contained_panics: {} };
  const scan = (file, out) => run(zv, ['analysis', 'tactical', '--demo', file, '--out', out], { timeout: 120_000, maxMB: 4000, env: { ...process.env, ZV_DATA_DIR: path.join(work, 'obs') } });
  const intact = await scan(demo, path.join(work, 'intact.json'));
  if (intact.code !== 0) throw new Error(`the intact demo does not parse: ${intact.out.slice(-1500)}`);
  let n = 0;
  const worker = async (id) => {
    while (Date.now() < until) {
      n += 1;
      const caseSeed = (seed + n * 7919) >>> 0;
      const { data, steps } = mutate(rng(caseSeed), buffer, list);
      const file = path.join(work, `mutated-${id}.dem`);
      const out = path.join(work, `mutated-${id}.json`);
      fs.writeFileSync(file, data);
      const result = await scan(file, out);
      report.runs += 1;
      const detail = `seed ${caseSeed}: ${steps.join('; ')}\n${result.out.slice(0, 5000)}`;
      const input = { data, ext: '.dem' };
      if (result.tooBig) findings.add('demos', 'memory', 'over 4 GB to read a damaged demo', detail, input);
      else if (result.timedOut) {
        if ((await scan(file, out)).timedOut) findings.add('demos', 'hang', 'over 120 s to read a damaged demo', detail, input);
      } else if (/^(panic:|fatal error:)/m.test(result.out)) findings.add('demos', 'crash', crashSignature(result.out), detail, input);
      else if (result.code === 0) report.read += 1;
      else {
        report.refused += 1;
        const contained = /parser panicked: ([^"\n]*)/.exec(result.out)?.[1].replace(/\d+/g, 'N').slice(0, 140);
        if (contained) report.contained_panics[contained] = (report.contained_panics[contained] ?? 0) + 1;
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, (_, i) => worker(i)));
  log(`demos: ${report.runs} runs`);
  return report;
}
