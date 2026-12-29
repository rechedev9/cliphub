import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO } from './lib.mjs';

const OFF_LIMITS = [
  /^\/api\/storage\/files/, /^\/api\/practice/, /bot-replay$/, /^\/api\/steam/, /^\/api\/clipmind/, /^\/api\/youtube/, /^\/api\/faceit\/(players|matches|rankings|flags)/,
  /^\/api\/autopilot\/(scan|matches)/, /^\/api\/demos\/import-url/, /\/voice\/plugin\/setup$/, /\/transcriber\/install$/, /^\/api\/feedback$/, /\/share$/, /\/gallery$/,
  /refresh-stats$/, /\/pro-(matches|teams|lineups|follows)/, /\/faceit$/, /^\/api\/events$/,
];

function sources(dir) {
  return fs.readdirSync(dir).filter((name) => name.endsWith('.go') && !name.endsWith('_test.go')).map((name) => fs.readFileSync(path.join(dir, name), 'utf8').replaceAll('\r', ''));
}

const packages = new Map();
function structs(pkg) {
  if (packages.has(pkg)) return packages.get(pkg);
  const found = new Map();
  packages.set(pkg, found);
  const dir = path.join(REPO, 'internal', pkg);
  if (!fs.existsSync(dir)) return found;
  for (const text of sources(dir)) {
    for (const match of text.matchAll(/^(?:type )?\t?(\w+) struct \{\n([\s\S]*?)^\t?\}/gm)) found.set(match[1], match[2]);
    for (const match of text.matchAll(/^type (\w+) (string|int|int64|float64|bool|\[\][\w.]+)$/gm)) found.set(match[1], { alias: match[2] });
  }
  return found;
}

function schemaOf(type, pkg, depth) {
  const t = type.trim().replace(/^\*/, '');
  if (t.startsWith('[]')) return { list: schemaOf(t.slice(2), pkg, depth) };
  if (t.startsWith('map[')) return { map: schemaOf(t.slice(t.indexOf(']') + 1), pkg, depth) };
  if (/^(string|bool|u?int\d*|float\d+)$/.test(t)) return { kind: t.startsWith('float') ? 'float' : /int/.test(t) ? 'int' : t };
  if (t === 'uuid.UUID') return { kind: 'uuid' };
  if (t === 'time.Time') return { kind: 'time' };
  if (depth > 6) return { kind: 'any' };
  const [owner, name] = t.includes('.') ? t.split('.') : [pkg, t];
  const body = structs(owner).get(name);
  if (!body) return { kind: 'any' };
  if (body.alias) return schemaOf(body.alias, owner, depth + 1);
  return fieldsOf(body, owner, depth + 1);
}

function fieldsOf(body, pkg, depth) {
  const fields = {};
  for (const match of body.matchAll(/^\s*(\w+)\s+([^\s`]+(?:\s*\{)?)\s+`json:"([\w-]+)[^`]*`/gm)) {
    if (match[3] !== '-') fields[match[3]] = schemaOf(match[2], pkg, depth);
  }
  for (const match of body.matchAll(/^\s*((?:\w+\.)?[A-Z]\w*|[a-z]\w*)$/gm)) Object.assign(fields, schemaOf(match[1], pkg, depth).fields);
  return { fields };
}

export function loadRoutes() {
  const texts = sources(path.join(REPO, 'internal', 'httpapi'));
  const handlers = new Map();
  for (const text of texts) {
    for (const match of text.matchAll(/^func \(h \*Handlers\) (\w+)\(w http\.ResponseWriter[^\n]*\n([\s\S]*?)^\}/gm)) handlers.set(match[1], { body: match[2], file: text });
  }
  const routes = [];
  let skipped = 0;
  for (const match of texts.join('\n').matchAll(/\.(Get|Post|Put|Patch|Delete)\("(\/[^"]*)", h\.(\w+)\)/g)) {
    const [, method, pattern, name] = match;
    if (OFF_LIMITS.some((rule) => rule.test(pattern))) { skipped += 1; continue; }
    const handler = handlers.get(name) ?? { body: '', file: '' };
    const variable = /decode\w*JSON\w*\([^\n]*?&(\w+)/.exec(handler.body)?.[1];
    const inline = variable && new RegExp(`var ${variable} struct \\{\\n([\\s\\S]*?)^\\t\\}`, 'm').exec(handler.body)?.[1];
    const named = variable && new RegExp(`(?:var ${variable} |${variable} := )(?!struct)([\\w.\\[\\]]+)`).exec(handler.body)?.[1];
    const schema = inline ? fieldsOf(inline, 'httpapi', 0) : named ? schemaOf(named, 'httpapi', 0) : null;
    const query = [...new Set([...handler.file.matchAll(/(?:Query\(\)|query|q|values)\.(?:Get|Has)\("(\w+)"\)|(?:query|q|values)\["(\w+)"\]/g)].map((m) => m[1] ?? m[2]))];
    const upload = [...new Set([...(handler.body + (/(?:FormName|MultipartReader|FormFile|receive\w+)\(/.test(handler.body) ? handler.file : '')).matchAll(/FormFile\("(\w+)"\)|FormName\(\) [!=]= "(\w+)"|case "(\w+)":/g)].map((m) => m[1] ?? m[2] ?? m[3]))];
    routes.push({ method: method.toUpperCase(), pattern, schema, query, upload: method === 'Post' && /(?:FormFile|MultipartReader|receive\w+)\(/.test(handler.body) ? upload : [] });
  }
  const unique = new Map(routes.map((route) => [`${route.method} ${route.pattern}`, route]));
  if (unique.size < 100) throw new Error(`only ${unique.size} routes found: the route table changed shape`);
  return { routes: [...unique.values()], skipped };
}
