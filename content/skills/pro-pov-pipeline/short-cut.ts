import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// The edit every Short gets before it goes up (the user's decision, 2026-11-27): viewers watch 3 to
// 10 s of a Short, so it starts on the action, says what is about to happen and ends on the last
// kill. --keep lists the stretches of Studio's render that stay, in order: the first one starts
// about 1.5 s before the first shot, the last one ends about 0.7 s after the last kill, and a gap
// between two stretches drops dead time between kills. The hook shows in gold for the first 1.6 s.
// HUD, kill feed, badges and audio stay as rendered.
const usage = `usage: bun short-cut.ts --in <short.mp4> --keep <a-b[,c-d...]> --hook <PLAY TEXT> --out <short>-cut.mp4`;
const allowed = /^[A-Z0-9 .%!?-]+$/;

const argv = process.argv.slice(2);
const opts = new Map<string, string>();
for (let i = 0; i < argv.length; i += 2) {
  if (!argv[i]?.startsWith("--") || argv[i + 1] === undefined) throw new Error(usage);
  opts.set(argv[i].slice(2), argv[i + 1]);
}
const need = (k: string) => {
  const v = opts.get(k);
  if (!v) throw new Error(`missing --${k}\n${usage}`);
  return v;
};
const input = need("in");
const out = need("out");
const hook = need("hook").toUpperCase();
if (!existsSync(input)) throw new Error(`missing ${input}`);
if (input === out) throw new Error("--out must not be the input file");
if (!allowed.test(hook)) throw new Error(`"${hook}" may hold only A-Z, 0-9, space and . % ! ? -`);
if (hook.split(" ").length > 4) throw new Error("--hook takes at most 4 words");

const ranges = need("keep").split(",").map((part) => {
  const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(part.trim());
  if (!m) throw new Error(`--keep "${part}" is not <start>-<end> in seconds`);
  return { from: Number(m[1]), to: Number(m[2]) };
});
let last = 0;
for (const r of ranges) {
  if (r.from < last) throw new Error("--keep stretches must be in order and must not overlap");
  if (r.to - r.from < 0.5) throw new Error(`--keep ${r.from}-${r.to} is shorter than 0.5 s`);
  last = r.to;
}
const total = ranges.reduce((sum, r) => sum + r.to - r.from, 0);
if (total < 3) throw new Error(`the cut would be ${total.toFixed(1)} s long: keep 3 s or more`);
if (total > 45) throw new Error(`the cut would be ${total.toFixed(1)} s long: 45 s is the limit`);

const saira = join(import.meta.dir, "fonts", "Saira-ExtraBold.ttf");
const tools = join(process.env.APPDATA ?? "", "cliphub-studio", "tools", "ffmpeg");
let ffmpeg = "";
for (const version of readdirSync(tools))
  for (const build of readdirSync(join(tools, version))) {
    const exe = join(tools, version, build, "bin", "ffmpeg.exe");
    if (existsSync(exe)) ffmpeg = exe;
  }
if (!ffmpeg) throw new Error(`no ffmpeg.exe under ${tools}`);

const font = saira.replaceAll("\\", "/").replace(/^([A-Za-z]):/, "$1\\:");
// One line up to 12 characters, otherwise smaller; centred at 40 % of the height, clear of the
// scoreboard and kill feed at the top and of Studio's play badge lower down.
const size = Math.min(150, Math.floor(1000 / (0.6 * hook.length)));
const text =
  `drawtext=fontfile='${font}':expansion=none:text='${hook}':fontsize=${size}:fontcolor=0xFFC52E:` +
  `borderw=${Math.round(size / 14)}:bordercolor=0x160600:shadowcolor=black@0.7:shadowx=0:shadowy=${Math.round(size / 20)}:` +
  `x=(w-text_w)/2:y=h*0.40-text_h/2:enable='lt(t,1.6)'`;

const parts = ranges.map(
  (r, i) =>
    `[0:v]trim=start=${r.from}:end=${r.to},setpts=PTS-STARTPTS[v${i}];` +
    `[0:a]atrim=start=${r.from}:end=${r.to},asetpts=PTS-STARTPTS[a${i}];`,
);
const joined = ranges.map((_, i) => `[v${i}][a${i}]`).join("");

// The subscribe card (the user's decision, 2026-11-28, replacing the opaque SUBSCRIBE and Discord
// card of 2026-11-27, which used an old logo): a translucent pill with the channel's current avatar,
// its name and a red SUBSCRIBE button, fading in over the last 1.5 s, centred under Studio's play badge,
// clear of YouTube's buttons on the right and its title at the bottom. The play stays visible
// through it. The Discord invite lives in the description's second line. Frame: 1080x1920.
const logo = join(homedir(), "Videos", "cliphub-youtube", "brand", "channel-avatar.jpg");
if (!existsSync(logo)) throw new Error(`missing the channel avatar ${logo}`);
const cardSeconds = 1.5;
const cw = 640;
const ch = 160;
const r = ch / 2;
const pill = `if(lte(X,${r}),lte(hypot(X-${r},Y-${r}),${r}),if(gte(X,${cw - r}),lte(hypot(X-${cw - r},Y-${r}),${r}),1))`;
const card =
  `color=c=black:s=${cw}x${ch}:r=60:d=${total.toFixed(3)},format=rgba,geq=r=12:g=13:b=16:a='150*${pill}'[cbg];` +
  `[1:v]scale=124:124,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*lte(hypot(X-62,Y-62),61)'[lg];` +
  `[cbg][lg]overlay=x=18:y=18,` +
  `drawtext=fontfile='${font}':expansion=none:text='ClipHub':fontsize=54:fontcolor=white:x=166:y=20,` +
  `drawbox=x=166:y=90:w=250:h=50:color=0xE62117:t=fill,` +
  `drawtext=fontfile='${font}':expansion=none:text='SUBSCRIBE':fontsize=32:fontcolor=white:x=166+(250-text_w)/2:y=90+(50-text_h)/2,` +
  `format=rgba,colorchannelmixer=aa=0.92,fade=t=in:st=${(total - cardSeconds).toFixed(3)}:d=0.25:alpha=1[card]`;
const graph =
  `${parts.join("")}${joined}concat=n=${ranges.length}:v=1:a=1[v][a];${card};` +
  `[v]${text}[t];[t][card]overlay=x=(W-w)/2:y=1440:enable='gte(t,${(total - cardSeconds).toFixed(3)})':eof_action=pass[vo]`;

const run = Bun.spawnSync([
  ffmpeg, "-y", "-loglevel", "error", "-i", input, "-loop", "1", "-i", logo, "-filter_complex", graph, "-map", "[vo]", "-map", "[a]",
  "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out,
]);
if (run.exitCode !== 0) throw new Error(`ffmpeg failed: ${run.stderr.toString()}`);
console.log(`wrote ${out} (${total.toFixed(1)} s, ${ranges.length} stretch(es), hook "${hook}")`);
