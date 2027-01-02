import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { DatabaseSync } from 'node:sqlite';
import { crashSignature, killTree, log, residentMB, rng, sleep, start } from './lib.mjs';
import { loadRoutes } from './routes.mjs';
import { frames, mutate } from './demos.mjs';

const TEXT = ['', ' ', 'a', 'Ñandú 🎯', '../../../../etc/passwd', '..\\..\\x', '\u0000', '\u202e abc', '<script>x</script>', "'; DROP TABLE matches; --", '%', '%s%n', 'null', 'x'.repeat(300), 'é'.repeat(5000), '{}', 'de_dust2', 'de_mirage', 'CT', 'T', 'smoke', '#ff0000', '2026-12-27T21:00:00Z'];
const NUMBER = [0, 1, 2, 3, 4, -1, 0.5, 64, 999, 65536, 2147483648, -2147483649, 9007199254740991, 1e19, 1e308, -1e308];
const SLOW_MS = 30_000;
const KEEP = 0.8;
const REFILL_MS = 20_000;
const LOG_CHUNK = 16 * 1024 * 1024;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}

async function boot(binary, work, sink) {
  const port = await freePort();
  const token = randomBytes(32).toString('hex');
  const logFile = path.join(work, 'orchestrator.log');
  const from = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;
  const output = fs.openSync(logFile, 'a');
  const home = path.join(work, 'home');
  const missing = path.join(work, 'missing');
  fs.mkdirSync(home, { recursive: true });
  const child = start(binary, [], {
    cwd: work, stdio: ['ignore', output, output],
    env: {
      PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: path.join(home, 'config'), TMPDIR: home, LANG: 'C.UTF-8', GOTRACEBACK: 'all',
      ZV_DATABASE_URL: 'sqlite', ZV_DATA_DIR: path.join(work, 'data'), ZV_HTTP_ADDR: `127.0.0.1:${port}`, ZV_WEB_ORIGIN: `http://127.0.0.1:${port}`, ZV_MUTATION_TOKEN: token,
      ZV_COMMUNITY_URL: sink, HTTP_PROXY: sink, HTTPS_PROXY: sink, NO_PROXY: '127.0.0.1,localhost',
      ZV_RECORDER_PATH: missing, ZV_HLAE_PATH: missing, ZV_CS2_PATH: missing, ZV_EDITOR_PATH: missing, ZV_COMPOSER_PATH: missing, ZV_YTDLP_PATH: missing,
    },
  });
  fs.closeSync(output);
  const server = { child, port, token, logFile, from, origin: `http://127.0.0.1:${port}` };
  for (let i = 0; i < 120; i += 1) {
    if (child.exitCode !== null) break;
    try { if ((await fetch(`${server.origin}/healthz`)).ok) return server; } catch { await sleep(500); continue; }
    await sleep(500);
  }
  return Object.assign(server, { failed: true });
}

function newLog(server, from = server.from) {
  const kept = [];
  const chunk = Buffer.alloc(LOG_CHUNK);
  const decoder = new StringDecoder('utf8');
  const file = fs.openSync(server.logFile, 'r');
  let rest = '';
  const keep = (line) => { if (!line.includes('[cliphub-diagnostic]') || /panic|fatal error: /.test(line)) kept.push(Buffer.from(line).toString('utf8')); };
  try {
    for (let at = from, read; (read = fs.readSync(file, chunk, 0, chunk.length, at)) > 0; at += read) {
      const lines = (rest + decoder.write(chunk.subarray(0, read))).split('\n');
      rest = lines.pop();
      lines.forEach(keep);
    }
  } finally {
    fs.closeSync(file);
  }
  keep(rest);
  return kept.join('\n');
}

const appLog = (server) => newLog(server, Math.max(server.from, fs.statSync(server.logFile).size - LOG_CHUNK)).split('\n').filter((line) => !line.includes('[cliphub-diagnostic]')).slice(-12).join('\n').slice(-3000);

async function call(server, method, target, body, headers = {}) {
  const began = Date.now();
  try {
    const response = await fetch(server.origin + target, { method, body, headers: { 'X-ClipHub-Token': server.token, ...headers }, signal: AbortSignal.timeout(SLOW_MS), redirect: 'manual' });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, bytes, ms: Date.now() - began };
  } catch (error) {
    return { status: 0, bytes: Buffer.alloc(0), ms: Date.now() - began, error: error.name === 'TimeoutError' ? 'timeout' : String(error.cause?.code ?? error.message) };
  }
}

const json = (result) => { try { return JSON.parse(result.bytes.toString('utf8')); } catch { return null; } };

function value(r, schema, pool, name = '', depth = 0) {
  if (r.chance(0.04)) return r.pick([null, [], {}, '', -1, true]);
  if (schema.fields) {
    const out = {};
    for (const [key, field] of Object.entries(schema.fields)) if (r.chance(0.8)) out[key] = value(r, field, pool, key, depth + 1);
    return out;
  }
  if (schema.list) return Array.from({ length: depth < 2 && r.chance(0.05) ? 400 : r.int(4) }, () => value(r, schema.list, pool, name, depth + 2));
  if (schema.map) return Object.fromEntries(Array.from({ length: r.int(4) }, () => [r.pick(TEXT), value(r, schema.map, pool, '', depth + 2)]));
  if (schema.kind === 'uuid') return r.chance(0.85) && pool.ids.length ? r.pick(pool.ids) : randomUUID();
  if (schema.kind === 'bool') return r.chance(0.5);
  if (schema.kind === 'int') return Math.trunc(r.chance(0.6) ? r.int(6) : r.pick(NUMBER));
  if (schema.kind === 'float') return r.chance(0.6) ? r.next() * 10 : r.pick(NUMBER);
  if (schema.kind === 'time') return r.chance(0.7) ? '2026-12-27T21:00:00Z' : r.pick(['0001-01-01T00:00:00Z', '9999-12-31T23:59:59Z', 'yesterday']);
  if (schema.kind === 'string') {
    if (/steam/.test(name) && r.chance(0.8) && pool.steam.length) return r.pick(pool.steam);
    if (/(^|_)id$/.test(name) && r.chance(0.7) && pool.ids.length) return r.pick(pool.ids);
    return r.chance(0.35) && pool.words.length ? r.pick(pool.words) : r.pick(TEXT);
  }
  return r.pick([null, {}, [], 1, 'x', { a: [{}] }]);
}

function harvest(pool, data, key = '') {
  if (Array.isArray(data)) { for (const item of data.slice(0, 40)) harvest(pool, item, key); return; }
  if (data && typeof data === 'object') { for (const [name, item] of Object.entries(data)) harvest(pool, item, name); return; }
  if (typeof data !== 'string' || !data) return;
  const list = /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(data) ? pool.ids : /^7656\d{13}$/.test(data) ? pool.steam : data.length < 40 ? pool.words : null;
  if (list && !list.includes(data)) { if (list.length < 400) list.push(data); else list[Math.floor(Math.random() * 400)] = data; }
}

function owned(pool, collection, r) {
  const own = pool.owned.get(collection);
  if (own?.length && r.chance(0.85)) return own;
  return pool.ids.length ? pool.ids : [randomUUID()];
}

function remember(pool, pattern, data) {
  harvest(pool, data);
  const collection = pattern.split('/{')[0];
  const items = Object.values(data ?? {}).filter(Array.isArray).flat().concat(data);
  const ids = items.map((item) => item?.id ?? item?.job_id).filter((id) => typeof id === 'string');
  if (ids.length) pool.owned.set(collection, [...new Set([...ids, ...(pool.owned.get(collection) ?? [])])].slice(0, 60));
}

function request(r, route, pool) {
  const target = route.pattern.replace(/\{([^}]+)\}/g, (_, param) => {
    const name = param.split(':')[0];
    let part;
    if (r.chance(0.12)) part = r.pick(TEXT.slice(2)).slice(0, 400);
    else if (/round|index|line|revision/.test(name)) part = String(r.chance(0.7) ? 1 + r.int(5) : r.pick(NUMBER));
    else if (/steamid/.test(name)) part = r.pick([...pool.steam, '0']);
    else if (name === 'map') part = r.pick(['de_dust2', 'de_mirage', 'de_nuke', 'x']);
    else if (name === 'key') part = r.pick(['ct-start', 't-start']);
    else if (/^id$|Id$|match|clip/.test(name)) part = r.pick(owned(pool, route.pattern.slice(0, route.pattern.indexOf('{') - 1), r));
    else part = r.pick([...pool.words, 'viral-60-clean', 'a.mp4']);
    return encodeURIComponent(part);
  });
  const params = new URLSearchParams();
  for (const name of route.query) {
    if (!r.chance(0.4)) continue;
    const kind = /round|limit|offset|min|max|size|x|y|z|tick|second/.test(name) ? NUMBER : /id|match|team/.test(name) ? pool.ids : /steam|player/.test(name) ? pool.steam : pool.words;
    params.append(name, String(r.pick(r.chance(0.2) || !kind.length ? TEXT : kind)));
  }
  const search = params.size ? `?${params}` : '';
  if (route.method === 'GET' || route.method === 'DELETE') return { target: target + search };
  if (route.upload.length) {
    const form = new FormData();
    for (const name of route.upload) form.append(name, new Blob([r.chance(0.3) ? Buffer.alloc(0) : randomBytes(1 + r.int(4096))]), r.pick(['a.dem', 'a.png', '../a.dem', 'ñ.zip', 'x'.repeat(400)]));
    return { target: target + search, body: form };
  }
  let body = JSON.stringify(route.schema ? value(r, route.schema, pool) : r.pick([{}, null, [], { id: 1 }]));
  if (r.chance(0.04)) body = body.slice(0, r.int(body.length + 1));
  if (r.chance(0.01)) body = '['.repeat(20_000);
  return { target: target + search, body, headers: { 'content-type': 'application/json' } };
}

async function upload(server, target, field, data, name) {
  const form = new FormData();
  form.append(field, new Blob([data]), name);
  return call(server, 'POST', target, form);
}

async function settle(server, until) {
  while (Date.now() < until && server.child.exitCode === null) {
    const demos = json(await call(server, 'GET', '/api/library/demos'))?.demos ?? [];
    if (demos.length && demos.every((demo) => !['queued', 'parsing'].includes(demo.state))) return demos;
    await sleep(1000);
  }
  return null;
}

export async function apiPhase({ findings, until, workers, seed, binary, work, demo }) {
  let blocked = 0;
  const proxy = http.createServer((_, response) => { blocked += 1; response.writeHead(502); response.end(); });
  proxy.on('connect', (_, socket) => { blocked += 1; socket.on('error', () => {}); socket.end('HTTP/1.1 502 Blocked\r\n\r\n'); });
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const sink = `http://127.0.0.1:${proxy.address().port}`;
  const { routes, skipped } = loadRoutes();
  const report = { routes: routes.length, off_limits: skipped, requests: 0, statuses: {}, reached: 0, blocked_outbound: 0, restarts: 0 };
  const pool = { ids: [], steam: [], words: [], owned: new Map() };
  const recent = [];
  const reached = new Set();
  let server;

  const died = (when) => {
    const text = newLog(server);
    findings.add('api', 'crash', crashSignature(text) ?? `exit ${server.child.exitCode ?? server.child.signalCode} ${when}`, `${when}\nlast requests:\n${recent.slice(-workers * 2).join('\n')}\n\n${text.slice(-4000)}`);
  };
  const launch = async (when) => {
    server = await boot(binary, work, sink);
    if (server.failed) { died(when); killTree(server.child); throw new Error(`the orchestrator does not start ${when}`); }
  };
  const judge = (label, result, line, body) => {
    report.requests += 1;
    report.statuses[result.status] = (report.statuses[result.status] ?? 0) + 1;
    if (result.status >= 200 && result.status < 300) reached.add(label);
    const input = typeof body === 'string' ? body.slice(0, 1500) : '';
    if (result.status === 500) findings.add('api', '500', label, `${line}\n${input}\n${appLog(server)}`);
    if (result.error === 'timeout') findings.add('api', 'hang', `${label} over ${SLOW_MS / 1000} s`, `${line}\n${input}`);
  };

  try {
    await launch('on an empty library');
    if (demo) {
      const imported = await upload(server, '/api/library/demos', 'demo', fs.readFileSync(demo), 'match.dem');
      if (json(imported)?.demos?.[0]?.status !== 'imported') throw new Error(`the intact demo is refused: ${imported.status} ${imported.bytes.toString('utf8').slice(0, 400)}`);
      const demos = await settle(server, Date.now() + 300_000);
      if (demos?.[0].state !== 'ready') throw new Error(`the intact demo never became a match: ${JSON.stringify(demos)}`);
      await upload(server, '/api/jobs', 'demo', fs.readFileSync(demo), 'match.dem');
    }
    const learn = async () => {
      for (const route of routes) {
        if (route.method !== 'GET' || route.pattern.includes('{')) continue;
        const data = json(await call(server, 'GET', route.pattern));
        if (data) remember(pool, route.pattern, data);
      }
    };
    await learn();

    const r = rng(seed);
    const calm = residentMB(server.child.pid);
    const loadEnd = until - Math.min(180_000, (until - Date.now()) * 0.3);
    let peak = calm;
    const worker = async () => {
      while (Date.now() < loadEnd && !server.failed) {
        if (server.child.exitCode !== null || server.child.signalCode) return;
        const route = r.pick(routes);
        if (route.method === 'DELETE' && r.chance(KEEP)) continue;
        const { target, body, headers } = request(r, route, pool);
        const line = `${route.method} ${target.slice(0, 500)}`;
        recent.push(line);
        if (recent.length > 400) recent.splice(0, 200);
        const result = await call(server, route.method, target, body, headers);
        judge(`${route.method} ${route.pattern}`, result, line, body);
        if (result.status === 200 || result.status === 201) remember(pool, route.pattern, json(result));
        peak = Math.max(peak, residentMB(server.child.pid));
      }
    };
    const refill = async () => {
      while (demo && Date.now() < loadEnd && server.child.exitCode === null && !server.child.signalCode) {
        await upload(server, '/api/library/demos', 'demo', fs.readFileSync(demo), 'match.dem');
        await learn();
        await sleep(Math.min(REFILL_MS, Math.max(0, loadEnd - Date.now())));
      }
    };
    while (Date.now() < loadEnd) {
      await Promise.all([refill(), ...Array.from({ length: workers }, worker)]);
      if (Date.now() < loadEnd) {
        died('under load');
        report.restarts += 1;
        if (report.restarts > 10) break;
        await launch('after a crash under load');
        await learn();
      }
    }
    await sleep(5000);
    report.memory_mb = { calm: Math.round(calm), peak: Math.round(peak), after: Math.round(residentMB(server.child.pid)) };
    if (peak > 4000) findings.add('api', 'memory', 'over 4 GB under load', JSON.stringify(report.memory_mb));

    if (demo) {
      log('api: damaged uploads, then a kill in the middle');
      const buffer = fs.readFileSync(demo);
      const list = frames(buffer);
      const damaged = Array.from({ length: 12 }, (_, i) => mutate(rng(seed + i), buffer, list).data);
      for (const [i, data] of damaged.entries()) {
        const line = `POST /api/library/demos (damaged demo, seed ${seed + i})`;
        recent.push(line);
        judge('POST /api/library/demos (damaged demo)', await upload(server, '/api/library/demos', 'demo', data, `damaged-${i}.dem`), line);
      }
      const pings = await Promise.all(Array.from({ length: 40 }, () => call(server, 'GET', '/api/library/matches')));
      report.slowest_read_while_parsing_ms = Math.max(...pings.map((ping) => ping.ms));
    }
    if (server.child.exitCode !== null || server.child.signalCode) died('with damaged demos');
    if (/http: panic serving|panic: /.test(newLog(server))) findings.add('api', 'panic', crashSignature(newLog(server)), newLog(server).slice(-5000));
    killTree(server.child);
    await sleep(1000);
    const database = new DatabaseSync(path.join(work, 'data', 'jobs.db'));
    const integrity = database.prepare('PRAGMA integrity_check').all().map((row) => Object.values(row)[0]).join('; ');
    const foreign = database.prepare('PRAGMA foreign_key_check').all();
    database.close();
    report.database = integrity;
    if (integrity !== 'ok') findings.add('api', 'database', 'integrity_check fails after a kill', integrity);
    if (foreign.length) findings.add('api', 'database', 'rows point at missing rows', JSON.stringify(foreign.slice(0, 20)));
    await launch('after a kill');
    for (const route of ['/api/library/demos', '/api/library/matches', '/api/library/teams', '/api/library/playlists', '/api/library/reports', '/api/jobs', '/api/stream-jobs']) {
      recent.push(`GET ${route}`);
      judge(`GET ${route} (after a kill)`, await call(server, 'GET', route), `GET ${route}`);
    }
    if (demo) {
      const left = await settle(server, until);
      if (!left && Date.now() >= until) report.unsettled = true;
    }
    if (server.child.exitCode !== null || server.child.signalCode) died('after a kill');
  } finally {
    if (server) killTree(server.child);
    proxy.closeAllConnections();
    proxy.close();
  }
  report.reached = reached.size;
  report.never_reached = routes.map((route) => `${route.method} ${route.pattern}`).filter((label) => !reached.has(label));
  report.blocked_outbound = blocked;
  return report;
}
