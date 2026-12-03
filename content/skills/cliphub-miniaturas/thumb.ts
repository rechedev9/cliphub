import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// ClipHub thumbnails, LOVE CS 2 art direction (user's order, 2026-11-25): a vivid Gemini map scene,
// the player's real HLTV portrait large in the foreground with a warm orange rim light. Since
// 2026-11-27 (user's order) the name, the FACEIT ELO and the hook are all large gold-style text, and
// the map goes in a small kill-feed box at the top left. Saira 800 for words, IBM Plex Mono for data (ClipHub's type).
const fonts = join(import.meta.dir, "fonts");
const saira = join(fonts, "Saira-ExtraBold.ttf");
const plex = join(fonts, "IBMPlexMono-SemiBold.ttf");

type Format = "pov" | "short";
type Hook = { x: number; w: number; cy: number; max: number };
type Layout = {
  width: number;
  height: number;
  portraitWidth: number;
  portraitX: string;
  cropH: number;
  hook: Hook;
  name: Hook;
  elo: Hook;
  map: { left: number; y: number; h: number };
};

const usage = `usage: bun thumb.ts --format pov|short --bg <gemini.jpg> --portrait <player.png | none> --top <NAME> --big <VALUE> --label <WHAT> [--faceit-elo <number>] [--play <HOOK>] [--extras inputs|comms] --out <file.png>
       bun thumb.ts --format pov --base <published thumbnail> [--faceit-elo <number>] [--play <HOOK>] [--extras inputs|comms] --out <file.png>`;
const allowed = /^[A-Z0-9 .%!?-]+$/;

function args(): Map<string, string> {
  const out = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (!key?.startsWith("--") || value === undefined) throw new Error(usage);
    out.set(key.slice(2), value);
  }
  return out;
}

function need(opts: Map<string, string>, key: string): string {
  const value = opts.get(key);
  if (!value) throw new Error(`missing --${key}\n${usage}`);
  return value;
}

function ffmpeg(): string {
  const root = join(process.env.APPDATA ?? "", "cliphub-studio", "tools", "ffmpeg");
  for (const version of readdirSync(root)) {
    for (const build of readdirSync(join(root, version))) {
      const exe = join(root, version, build, "bin", "ffmpeg.exe");
      if (existsSync(exe)) return exe;
    }
  }
  throw new Error(`no ffmpeg.exe under ${root}`);
}

function layout(format: Format, photo: boolean): Layout {
  if (format === "pov") {
    return {
      width: 1920, height: 1080, portraitWidth: 860, portraitX: "20", cropH: 0.66,
      // With a portrait the hook sits bottom right and overlaps the portrait's shoulder a little.
      hook: photo ? { x: 600, w: 1280, cy: 905, max: 280 } : { x: 120, w: 1680, cy: 870, max: 320 },
      name: photo ? { x: 880, w: 1000, cy: 150, max: 230 } : { x: 120, w: 1680, cy: 290, max: 250 },
      elo: photo ? { x: 880, w: 1000, cy: 390, max: 165 } : { x: 120, w: 1680, cy: 530, max: 180 },
      map: { left: 40, y: 40, h: 110 },
    };
  }
  // A Short keeps its text between y = 200 and y = 1720 (the band the channel's Shorts grid shows), and the boxes start at y = 310 so TikTok's 3:4 profile grid (y = 240 to 1680) shows them whole.
  return {
    // The portrait fills the bottom; the hook sits above the head so it never covers the face.
    width: 1080, height: 1920, portraitWidth: 940, portraitX: "(W-w)/2", cropH: 0.58,
    hook: { x: 40, w: 1000, cy: 1090, max: 270 },
    name: { x: 40, w: 1000, cy: 560, max: 230 },
    elo: { x: 40, w: 1000, cy: 780, max: 160 },
    map: { left: 40, y: 310, h: 100 },
  };
}

function ffpath(p: string): string {
  return p.replaceAll("\\", "/").replace(/^([A-Za-z]):/, "$1\\:");
}

const fit = (text: string, width: number, max: number, em: number) => Math.min(max, Math.floor(width / (em * text.length)));

// The hook: shadow and dark outline drawn on the picture, then a gold-to-orange gradient cut out by
// the same glyphs (alphamerge) and laid on top.
const gold = ["0xFFF4B8", "0xFFC52E", "0xFF7A00"];
const faceitOrange = ["0xFFD2A0", "0xFF7A1A", "0xFF4500"];

function hook(l: Layout, h: Hook, text: string, colors: string[], input: string, out: string): string[] {
  const size = fit(text, h.w, h.max, 0.68);
  const pos = `x=${h.x}+(${h.w}-text_w)/2:y=${h.cy}-text_h/2`;
  const glyphs = `fontfile='${ffpath(saira)}':expansion=none:text='${text}':fontsize=${size}:${pos}`;
  const top = Math.round(h.cy - size * 0.42);
  const bottom = Math.round(h.cy + size * 0.42);
  return [
    `[${input}]drawtext=${glyphs}:fontcolor=0x3A1200:borderw=${Math.round(size / 18)}:bordercolor=0x160600:shadowcolor=black@0.75:shadowx=0:shadowy=${Math.round(size / 22)}[hs${out}]`,
    `gradients=s=${l.width}x${l.height}:type=linear:speed=0:nb_colors=3:c0=${colors[0]}:c1=${colors[1]}:c2=${colors[2]}:x0=0:y0=${top}:x1=0:y1=${bottom},format=rgba[gold${out}]`,
    `color=black:s=${l.width}x${l.height},drawtext=${glyphs}:fontcolor=white,format=gray[mask${out}]`,
    `[gold${out}][mask${out}]alphamerge[fill${out}]`,
    `[hs${out}][fill${out}]overlay=shortest=1[${out}]`,
  ];
}

// A kill-feed-style box: dark fill, red frame, left edge at b.left.
function box(b: { left: number; y: number; h: number }, text: string, font: string, em: number, color: string, input: string, out: string, maxWidth: number): string[] {
  const size = fit(text, maxWidth, Math.round(b.h * 0.62), em);
  const pad = Math.round(b.h * 0.32);
  const w = Math.round(em * size * text.length + pad * 2);
  const x = b.left;
  return [
    `[${input}]drawbox=x=${x}:y=${b.y}:w=${w}:h=${b.h}:color=0x0B0B0D@0.82:t=fill,` +
      `drawbox=x=${x}:y=${b.y}:w=${w}:h=${b.h}:color=0xE0242B:t=5,` +
      `drawtext=fontfile='${ffpath(font)}':expansion=none:text='${text}':fontsize=${size}:fontcolor=${color}:` +
      `x=${x}+(${w}-text_w)/2:y=${b.y}+(${b.h}-text_h)/2[${out}]`,
  ];
}

// Since 2026-11-29 (user's order, after the POVs without a play hook fell to 0-5 views) a POV also
// carries its verified play (`--play`, the Short's hook such as `4K CLUTCH`) in white and red between the
// name and the K-D, and a red `+ INPUTS` or `+ INPUTS & COMMS` pill under the map box (`--extras`).
const red = ["0xFFFFFF", "0xFFE2E2", "0xFF4A4A"];
const playSlot = (elo: boolean): Hook => (elo ? { x: 880, w: 1000, cy: 625, max: 150 } : { x: 880, w: 1000, cy: 420, max: 175 });

function pill(text: string, input: string, out: string): string[] {
  const size = 50;
  const h = 84;
  const w = Math.round(0.6 * size * text.length + 56);
  return [
    `[${input}]drawbox=x=40:y=172:w=${w}:h=${h}:color=0xE0242B@0.95:t=fill,` +
      `drawbox=x=40:y=172:w=${w}:h=${h}:color=0x160600:t=4,` +
      `drawtext=fontfile='${ffpath(saira)}':expansion=none:text='${text}':fontsize=${size}:fontcolor=white:` +
      `shadowcolor=black@0.6:shadowx=0:shadowy=3:x=40+(${w}-text_w)/2:y=172+(${h}-text_h)/2[${out}]`,
  ];
}

const opts = args();
const format = need(opts, "format");
if (format !== "pov" && format !== "short") throw new Error(`--format must be pov or short\n${usage}`);
const play = opts.get("play")?.toUpperCase();
if (play !== undefined && !allowed.test(play)) throw new Error(`"${play}" may hold only A-Z, 0-9, space and . % ! ? -`);
const extras = opts.get("extras");
if (extras !== undefined && extras !== "inputs" && extras !== "comms") throw new Error(`--extras must be inputs or comms`);
const extraText = extras === "comms" ? "+ INPUTS & COMMS" : extras === "inputs" ? "+ INPUTS" : undefined;
const elo = opts.get("faceit-elo");
if (elo !== undefined && !/^\d{3,4}$/.test(elo)) throw new Error(`--faceit-elo must be a 3-4 digit number`);
const out = need(opts, "out");

// --base: a published POV thumbnail gets only the play and the pill on top (the 2026-11-29 retrofit).
const base = opts.get("base");
if (base !== undefined) {
  if (format !== "pov") throw new Error(`--base works only with --format pov`);
  if (!existsSync(base)) throw new Error(`missing ${base}`);
  const l = layout("pov", true);
  const g = [`[0]scale=${l.width}:${l.height}:flags=lanczos[b0]`];
  let last = "b0";
  if (play) { g.push(...hook(l, playSlot(elo !== undefined), play, red, last, "p1")); last = "p1"; }
  if (extraText) { g.push(...pill(extraText, last, "x1")); last = "x1"; }
  const run = Bun.spawnSync([ffmpeg(), "-y", "-loglevel", "error", "-i", base, "-filter_complex", g.join(";"), "-map", `[${last}]`, "-frames:v", "1", out]);
  if (run.exitCode !== 0) throw new Error(`ffmpeg failed: ${run.stderr.toString()}`);
  console.log(`wrote ${out} (${l.width}x${l.height})`);
  process.exit(0);
}

const texts = ["top", "big", "label"].map((k) => need(opts, k).toUpperCase());
for (const t of texts) if (!allowed.test(t)) throw new Error(`"${t}" may hold only A-Z, 0-9, space and . % ! ? -`);
const [top, big, label] = texts;
const bg = need(opts, "bg");
const portrait = need(opts, "portrait");
const photo = portrait !== "none";
for (const f of [bg, saira, plex, ...(photo ? [portrait] : [])]) if (!existsSync(f)) throw new Error(`missing ${f}`);

const l = layout(format, photo);
const W = l.width;
const H = l.height;
const graph: string[] = [
  // The scene stays vivid; only the lower part darkens a little so the gold hook reads.
  `[0]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},eq=saturation=1.15:contrast=1.06[scene]`,
  `color=black:s=${W}x${H},format=rgba,geq=r=0:g=0:b=0:a='if(gt(Y,${H}*0.5),170*pow((Y-${H}*0.5)/(${H}*0.5),1.4),0)'[shade]`,
  `[scene][shade]overlay[b0]`,
];
if (photo) {
  graph.push(
    // Head and shoulders, cut below the collarbone, upscaled from HLTV's 400 px bodyshot.
    `[1]crop=iw*0.80:ih*${l.cropH}:iw*0.10:0,scale=${l.portraitWidth}:-1:flags=lanczos,unsharp=5:5:0.8,format=rgba,split=3[p][g1][g2]`,
    // Warm rim light from the cutout's own silhouette: a wide orange halo and a tight gold edge.
    `[g1]geq=r=255:g=120:b=20:a='alpha(X,Y)',gblur=sigma=26:planes=8,colorchannelmixer=aa=2[halo]`,
    `[g2]geq=r=255:g=205:b=110:a='alpha(X,Y)',gblur=sigma=5:planes=8,colorchannelmixer=aa=2[edge]`,
    `[b0][halo]overlay=x=${l.portraitX}:y=H-h+20[b1]`,
    `[b1][edge]overlay=x=${l.portraitX}:y=H-h+8[b2]`,
    `[b2][p]overlay=x=${l.portraitX}:y=H-h+14[b3]`,
  );
}
// A FACEIT match puts "<elo> ELO" in FACEIT orange under the name; without a real ELO it is left out.
graph.push(
  ...hook(l, l.hook, big, gold, photo ? "b3" : "b0", "h1"),
  ...hook(l, l.name, top, gold, "h1", "n1"),
  ...(elo ? hook(l, l.elo, `${elo} ELO`, faceitOrange, "n1", "e1") : []),
  ...box(l.map, label, plex, 0.6, "0xFFC52E", elo ? "e1" : "n1", "m1", 600),
);
let last = "m1";
if (format === "pov" && photo && play) { graph.push(...hook(l, playSlot(elo !== undefined), play, red, last, "p1")); last = "p1"; }
if (format === "pov" && extraText) { graph.push(...pill(extraText, last, "x1")); last = "x1"; }

const run = Bun.spawnSync([
  ffmpeg(), "-y", "-loglevel", "error", "-i", bg,
  ...(photo ? ["-i", portrait] : []),
  "-filter_complex", graph.join(";"), "-map", `[${last}]`, "-frames:v", "1", out,
]);
if (run.exitCode !== 0) throw new Error(`ffmpeg failed: ${run.stderr.toString()}`);
console.log(`wrote ${out} (${W}x${H})`);
