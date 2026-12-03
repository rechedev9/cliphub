import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, extname, join } from "node:path";
import { parseArgs } from "node:util";

const authDir = process.env.YT_AUTH_DIR ?? join(homedir(), ".cliphub-lineup-short");
const clientPath = join(authDir, "youtube-client.json");
const tokenPath = join(authDir, "youtube-token.json");
const api = "https://www.googleapis.com/youtube/v3";
const uploadApi = "https://www.googleapis.com/upload/youtube/v3";
const scopes = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
const chunkBytes = 32 * 1024 * 1024;
const gamingCategory = "20";
const videoTypes: Record<string, string> = { ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska" };
const imageTypes: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
const hour = 60 * 60 * 1000;
const slotRules = {
  short: { hours: [2, 17, 20, 23], perDay: 4, lead: 3 * hour },
  long: { hours: [17, 20], perDay: 1, lead: 24 * hour },
} as const;
const madrid = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
// The channel's cadence (the user's decisions, 2026-11-26 and 2026-11-28): the day from 10:00 to
// 23:00 Madrid has fixed slots, 9 for Shorts (every 90 min) and 3 for long videos (10:00, 16:00,
// 20:00, plus 18:00 on Sundays), and each slot takes one video. `upload` picks the slot itself: public now when the
// current slot is free, otherwise scheduled for the start of the next free slot. The caller never
// chooses a time, because on 2026-11-28 a run read the rule and still put 13 videos up in 15 min.
const minute = 60 * 1000;
const shortSeconds = 180;
const cadenceDay = { from: 10 * 60, to: 23 * 60 };
const cadenceRules = {
  short: { starts: [600, 690, 780, 870, 960, 1050, 1140, 1230, 1320], gap: 60 * minute },
  long: { starts: [600, 960, 1200], gap: 90 * minute },
} as const;
// Sundays add a long slot at 18:00 (the user's decision, 2026-11-28): the weekly skins report goes out
// at 18:00 and the player story at 20:00.
const sundayLongStarts = [600, 960, 1080, 1200] as const;
function slotStarts(kind: Kind, date: string): readonly number[] {
  if (kind === "long" && new Date(`${date}T12:00:00Z`).getUTCDay() === 0) return sundayLongStarts;
  return cadenceRules[kind].starts;
}
// At most one day of slots uploaded in any 24 h: YouTube counts an upload when it is sent, not when
// it goes public, and a new channel's limit is reported at about 10 to 20 a day.
const uploadsPerDay = 12;
const ledgerPath = process.env.YT_LEDGER ?? join(homedir(), "Videos", "cliphub-youtube", "uploads.jsonl");

type Kind = "short" | "long";
type Taken = { id: string; at: number; kind: Kind | "any" };

type Video = {
  id: string;
  title: string;
  description: string;
  published: string;
  privacy: string;
  publishAt: string;
  seconds: number;
  views: number;
  likes: number;
  comments: number;
  category: string;
  language: string;
  tags: string[];
};

type Plan = {
  file: string;
  size: number;
  title: string;
  description: string;
  tags: string[];
  privacy: string;
  publishAt: string;
  language: string;
  category: string;
  thumbnail: string;
  paidPlacement: boolean;
};

function field(v: unknown, key: string): unknown {
  return typeof v === "object" && v !== null && key in v ? Reflect.get(v, key) : undefined;
}

function str(v: unknown, key: string): string {
  const x = field(v, key);
  return typeof x === "string" ? x : "";
}

function items(v: unknown, key: string): unknown[] {
  const x = field(v, key);
  return Array.isArray(x) ? x : [];
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function apiError(body: unknown): string {
  const e = field(body, "error");
  return str(e, "message") || str(body, "error_description") || JSON.stringify(e ?? body);
}

function client(): { id: string; secret: string } {
  if (!existsSync(clientPath)) throw new Error(`missing OAuth client ${clientPath}`);
  const installed = field(readJson(clientPath), "installed");
  const id = str(installed, "client_id");
  const secret = str(installed, "client_secret");
  if (!id || !secret) throw new Error(`${clientPath} is not a Desktop OAuth client`);
  return { id, secret };
}

async function accessToken(): Promise<string> {
  const c = client();
  const refresh = existsSync(tokenPath) ? str(readJson(tokenPath), "refresh_token") : "";
  if (!refresh) throw new Error(`no refresh token in ${tokenPath}: run "bun yt.ts auth"`);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: c.id, client_secret: c.secret, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const body: unknown = await res.json();
  const token = str(body, "access_token");
  if (!res.ok || !token) throw new Error(`token refresh failed (${str(body, "error")}): run "bun yt.ts auth" for invalid_grant`);
  return token;
}

async function get(c: { token: string; path: string; query: Record<string, string> }): Promise<unknown> {
  const res = await fetch(`${api}/${c.path}?${new URLSearchParams(c.query)}`, { headers: { authorization: `Bearer ${c.token}` } });
  const body: unknown = await res.json();
  if (!res.ok) throw new Error(`${c.path}: ${res.status} ${apiError(body)}`);
  return body;
}

async function myChannel(token: string): Promise<unknown> {
  const body = await get({ token, path: "channels", query: { part: "snippet,statistics,contentDetails", mine: "true" } });
  const channel = items(body, "items")[0];
  if (channel === undefined) throw new Error("the token has no YouTube channel");
  return channel;
}

function seconds(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return 0;
  const n = (i: number): number => Number(m[i] ?? 0);
  return ((n(1) * 24 + n(2)) * 60 + n(3)) * 60 + n(4);
}

function toVideo(v: unknown): Video {
  const snippet = field(v, "snippet");
  const status = field(v, "status");
  const stats = field(v, "statistics");
  return {
    id: str(v, "id"),
    title: str(snippet, "title"),
    description: str(snippet, "description"),
    published: str(snippet, "publishedAt"),
    privacy: str(status, "privacyStatus"),
    publishAt: str(status, "publishAt"),
    seconds: seconds(str(field(v, "contentDetails"), "duration")),
    views: Number(str(stats, "viewCount") || 0),
    likes: Number(str(stats, "likeCount") || 0),
    comments: Number(str(stats, "commentCount") || 0),
    category: str(snippet, "categoryId"),
    language: str(snippet, "defaultLanguage") || str(snippet, "defaultAudioLanguage"),
    tags: items(snippet, "tags").filter((t): t is string => typeof t === "string"),
  };
}

async function uploads(c: { token: string; limit: number }): Promise<Video[]> {
  const playlist = str(field(field(await myChannel(c.token), "contentDetails"), "relatedPlaylists"), "uploads");
  const ids: string[] = [];
  let page = "";
  for (let n = 0; n < 40 && ids.length < c.limit; n++) {
    const query: Record<string, string> = { part: "contentDetails", playlistId: playlist, maxResults: "50" };
    if (page) query.pageToken = page;
    const body = await get({ token: c.token, path: "playlistItems", query });
    for (const item of items(body, "items")) ids.push(str(field(item, "contentDetails"), "videoId"));
    page = str(body, "nextPageToken");
    if (!page) break;
  }
  const wanted = ids.slice(0, c.limit);
  const out: Video[] = [];
  for (let i = 0; i < wanted.length; i += 50) {
    const query = { part: "snippet,status,statistics,contentDetails", id: wanted.slice(i, i + 50).join(","), maxResults: "50" };
    for (const v of items(await get({ token: c.token, path: "videos", query }), "items")) out.push(toVideo(v));
  }
  return out.sort((a, b) => b.published.localeCompare(a.published));
}

function clock(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function madridParts(ms: number): { date: string; hour: number; offsetMinutes: number } {
  const p = Object.fromEntries(madrid.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), offsetMinutes: Math.round((wall - Math.floor(ms / 60000) * 60000) / 60000) };
}

function madridTime(c: { date: string; hour: number }): number {
  const [y = 0, m = 1, d = 1] = c.date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, c.hour);
  let ms = wall - hour;
  for (let i = 0; i < 3; i++) ms = wall - madridParts(ms).offsetMinutes * 60000;
  return ms;
}

function madridIso(ms: number): string {
  const p = madridParts(ms);
  const off = Math.abs(p.offsetMinutes);
  const sign = p.offsetMinutes < 0 ? "-" : "+";
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${p.date}T${pad(p.hour)}:00:00${sign}${pad(Math.floor(off / 60))}:${pad(off % 60)}`;
}

function freeSlots(c: { videos: Video[]; kind: "short" | "long"; count: number; after: number; lead: number }): string[] {
  const now = Date.now();
  const taken = c.videos
    .map((v) => ({ at: Date.parse(v.publishAt || v.published), kind: v.seconds > 180 ? "long" : "short" }))
    .filter((v) => !Number.isNaN(v.at) && v.at > now - 2 * 24 * hour);
  const rule = slotRules[c.kind];
  const start = Math.max(now + c.lead, c.after);
  const out: string[] = [];
  for (let day = 0; day < 30 && out.length < c.count; day++) {
    const date = madridParts(start + day * 24 * hour).date;
    for (const h of [...rule.hours].sort((a, b) => a - b)) {
      const at = madridTime({ date, hour: h });
      const sameDay = taken.filter((t) => t.kind === c.kind && madridParts(t.at).date === date).length;
      const clash = taken.some((t) => Math.abs(t.at - at) < 90 * 60 * 1000);
      if (at < start || at <= c.after || clash || sameDay >= rule.perDay || out.length >= c.count) continue;
      out.push(madridIso(at));
      taken.push({ at, kind: c.kind });
    }
  }
  return out;
}

function madridStamp(ms: number): string {
  const p = Object.fromEntries(madrid.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} Madrid`;
}

// ffprobe from PATH, else the one ClipHub Studio ships.
function ffprobePath(): string {
  if (!spawnSync("ffprobe", ["-version"]).error) return "ffprobe";
  const root = join(process.env.APPDATA ?? "", "cliphub-studio", "tools", "ffmpeg");
  const found = existsSync(root) ? readdirSync(root, { recursive: true, encoding: "utf8" }).find((p) => p.toLowerCase().endsWith("ffprobe.exe")) : undefined;
  if (!found) throw new Error("ffprobe is not on PATH or in ClipHub Studio's tools, so the cadence cannot be checked: nothing uploaded");
  return join(root, found);
}

function fileKind(file: string): Kind {
  const probe = spawnSync(ffprobePath(), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  const s = Number(String(probe.stdout ?? "").trim());
  if (probe.status !== 0 || !Number.isFinite(s) || s <= 0) throw new Error(`ffprobe could not read the length of ${file}, so the cadence cannot be checked: nothing uploaded`);
  return s > shortSeconds ? "long" : "short";
}

function readLedger(): Taken[] {
  if (!existsSync(ledgerPath)) return [];
  const out: Taken[] = [];
  for (const line of readFileSync(ledgerPath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const row: unknown = JSON.parse(line);
      const kind = str(row, "kind");
      const at = Date.parse(str(row, "at"));
      if ((kind === "short" || kind === "long") && !Number.isNaN(at)) out.push({ id: str(row, "id"), at, kind });
    } catch {
      continue;
    }
  }
  return out;
}

// What already went public or is scheduled: the channel's own list, with the kind from this PC's
// ledger when YouTube has not measured the video yet (a video still processing reports 0 s).
function takenTimes(videos: Video[]): Taken[] {
  const ledger = new Map(readLedger().map((t) => [t.id, t]));
  const out: Taken[] = [];
  for (const v of videos) {
    if (v.privacy !== "public" && !v.publishAt) continue;
    const at = Date.parse(v.publishAt || v.published);
    if (Number.isNaN(at)) continue;
    const known = ledger.get(v.id);
    const kind = known ? known.kind : v.seconds === 0 ? "any" : v.seconds > shortSeconds ? "long" : "short";
    out.push({ id: v.id, at, kind });
    ledger.delete(v.id);
  }
  const fresh = Date.now() - 2 * hour;
  for (const t of ledger.values()) if (t.at > fresh) out.push(t);
  return out;
}

function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

// The slot a moment falls in: its Madrid date and its number from 0, or null outside 10:00 to 23:00.
// A slot runs from its start to the next slot's start, and the last one to 23:00.
function slotOf(kind: Kind, ms: number): { date: string; index: number; start: number } | null {
  const p = Object.fromEntries(madrid.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const m = Number(p.hour) * 60 + Number(p.minute);
  const starts = slotStarts(kind, `${p.year}-${p.month}-${p.day}`);
  if (m < cadenceDay.from || m >= cadenceDay.to || m < (starts[0] ?? 0)) return null;
  let index = 0;
  while (index + 1 < starts.length && (starts[index + 1] ?? Infinity) <= m) index++;
  return { date: `${p.year}-${p.month}-${p.day}`, index, start: starts[index] ?? 0 };
}

// The Madrid start of a slot on a given Madrid day, as a timestamp.
function slotStartMs(date: string, start: number): number {
  const noon = Date.parse(`${date}T12:00:00Z`);
  const offset = madridParts(noon).offsetMinutes;
  return Date.parse(`${date}T${hhmm(start)}:00Z`) - offset * minute;
}

// The first moment of a free slot of this kind at or after `from`, within 4 days, or 0: the slot's
// start, or later in that same slot when the start is under the minimum gap from the last video.
function nextSlotStart(c: { taken: Taken[]; kind: Kind; from: number }): number {
  for (let day = 0; day < 5; day++) {
    const date = madridParts(c.from + day * 24 * hour).date;
    const starts = slotStarts(c.kind, date);
    for (let i = 0; i < starts.length; i++) {
      const end = slotStartMs(date, starts[i + 1] ?? cadenceDay.to);
      let at = Math.max(slotStartMs(date, starts[i] ?? 0), Math.ceil(c.from / minute) * minute);
      for (; at < end; at += minute) if (cadenceProblems({ taken: c.taken, kind: c.kind, at }).length === 0) return at;
    }
  }
  return 0;
}

function uploadsLastDay(): number {
  if (!existsSync(ledgerPath)) return 0;
  const since = Date.now() - 24 * hour;
  let n = 0;
  for (const line of readFileSync(ledgerPath, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      if (Date.parse(str(JSON.parse(line), "uploaded_at")) > since) n++;
    } catch {
      continue;
    }
  }
  return n;
}

function cadenceProblems(c: { taken: Taken[]; kind: Kind; at: number }): string[] {
  const out: string[] = [];
  const rule = cadenceRules[c.kind];
  const slot = slotOf(c.kind, c.at);
  if (!slot) return [`${madridStamp(c.at)} is outside the ${c.kind} slots (10:00 to 23:00 Madrid)`];
  const same = c.taken.filter((t) => t.kind === c.kind || t.kind === "any");
  const inSlot = same.filter((t) => {
    const s = slotOf(c.kind, t.at);
    return s !== null && s.date === slot.date && s.index === slot.index;
  });
  if (inSlot.length > 0) {
    const first = inSlot[0];
    const more = inSlot.length > 1 ? ` and ${inSlot.length - 1} more` : "";
    out.push(`${c.kind} slot ${slot.index + 1} of ${slotStarts(c.kind, slot.date).length} (${hhmm(slot.start)}) already has a video: ${first?.id} at ${madridStamp(first?.at ?? 0)}${more}`);
  }
  const near = same.filter((t) => Math.abs(t.at - c.at) < rule.gap).sort((a, b) => Math.abs(a.at - c.at) - Math.abs(b.at - c.at))[0];
  if (near && !inSlot.includes(near)) out.push(`another ${c.kind} video (${near.id}) is at ${madridStamp(near.at)}, under ${rule.gap / minute} min away`);
  return out;
}

function slotLabel(kind: Kind, ms: number): string {
  const slot = slotOf(kind, ms);
  return slot ? `${kind} slot ${slot.index + 1} of ${slotStarts(kind, slot.date).length}, ${hhmm(slot.start)}` : "no slot";
}

// One line per slot of a Madrid day, with the videos that took it.
function gridLines(c: { taken: Taken[]; kind: Kind; date: string }): string[] {
  const starts = slotStarts(c.kind, c.date);
  const out: string[] = [];
  for (let index = 0; index < starts.length; index++) {
    const start = starts[index] ?? 0;
    const ids = c.taken
      .filter((t) => t.kind === c.kind || t.kind === "any")
      .filter((t) => {
        const s = slotOf(c.kind, t.at);
        return s !== null && s.date === c.date && s.index === index;
      })
      .sort((a, b) => a.at - b.at)
      .map((t) => `${t.id} ${madridStamp(t.at).slice(11, 16)}`);
    out.push(`${c.kind} ${index + 1} ${hhmm(start)}  ${ids.length === 0 ? "free" : ids.join(", ")}${ids.length > 1 ? "  <- more than one" : ""}`);
  }
  return out;
}


// A Short with its own thumbnail serves sardefault.jpg; one that shows a frame of the video answers
// 404 there (checked on 11 of the channel's Shorts, 2026-11-28). Long videos have no such file.
async function shortHasThumbnail(id: string): Promise<boolean> {
  const res = await fetch(`https://i.ytimg.com/vi/${id}/sardefault.jpg?t=${Date.now()}`, { method: "HEAD" });
  return res.status === 200;
}

// The API accepts a thumbnail while YouTube still processes a Short and then drops it. Look at the
// public image, and set it again at the third and sixth look.
async function settleShortThumbnail(c: { token: string; id: string; image: string }): Promise<boolean> {
  for (let look = 1; look <= 8; look++) {
    await new Promise((done) => setTimeout(done, 15 * 1000));
    if (await shortHasThumbnail(c.id)) return true;
    if (look === 3 || look === 6) await setThumbnail(c).catch(() => undefined);
  }
  return false;
}

function checkPlan(p: Plan): string[] {
  const errors: string[] = [];
  if (!videoTypes[extname(p.file).toLowerCase()]) errors.push(`not a video file: ${p.file}`);
  if (p.title.length === 0 || p.title.length > 100) errors.push(`title has ${p.title.length} characters; YouTube allows 1 to 100`);
  if (/[<>]/.test(p.title + p.description)) errors.push("title and description cannot contain < or >");
  if (Buffer.byteLength(p.description) > 5000) errors.push("description is over 5000 bytes");
  if (!p.description.includes("discord.gg/4vggq8Udku")) errors.push("description is missing the ClipHub Discord invite https://discord.gg/4vggq8Udku (put it on line 2)");
  if (p.tags.join(",").length > 500) errors.push("tags are over 500 characters in total");
  if (!["private", "unlisted", "public"].includes(p.privacy)) errors.push(`privacy ${p.privacy} is not private, unlisted or public`);
  const at = Date.parse(p.publishAt);
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
  if (p.publishAt && (!iso.test(p.publishAt) || Number.isNaN(at))) errors.push(`publish-at ${p.publishAt} is not a date like 2026-11-24T17:00:00+01:00`);
  if (p.publishAt && at < Date.now() + 15 * 60 * 1000) errors.push("publish-at must be at least 15 minutes ahead");
  if (p.thumbnail && !imageTypes[extname(p.thumbnail).toLowerCase()]) errors.push("thumbnail must be .png or .jpg");
  if (p.thumbnail && existsSync(p.thumbnail) && statSync(p.thumbnail).size > 50 * 1024 * 1024) errors.push("thumbnail is over 50 MB");
  if (p.thumbnail && !existsSync(p.thumbnail)) errors.push(`missing thumbnail ${p.thumbnail}`);
  return errors;
}

async function sendFile(c: { token: string; session: string; plan: Plan }): Promise<string> {
  const fd = openSync(c.plan.file, "r");
  const puts = Math.ceil(c.plan.size / chunkBytes) + 3;
  try {
    let start = 0;
    for (let n = 0; n < puts; n++) {
      const len = Math.min(chunkBytes, c.plan.size - start);
      const chunk = Buffer.alloc(len);
      if (readSync(fd, chunk, 0, len, start) !== len) throw new Error("short read from the video file");
      const res = await fetch(c.session, {
        method: "PUT",
        redirect: "manual",
        headers: { authorization: `Bearer ${c.token}`, "content-range": `bytes ${start}-${start + len - 1}/${c.plan.size}` },
        body: chunk,
      });
      if (res.status === 308) {
        const got = /-(\d+)$/.exec(res.headers.get("range") ?? "");
        start = got ? Number(got[1]) + 1 : 0;
        process.stderr.write(`\r${Math.round((start / c.plan.size) * 100)}% `);
        continue;
      }
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error(`upload failed: ${res.status} ${apiError(body)}`);
      process.stderr.write("\r100%\n");
      return str(body, "id");
    }
  } finally {
    closeSync(fd);
  }
  throw new Error(`upload did not finish after ${puts} requests`);
}

async function upload(c: { token: string; plan: Plan }): Promise<string> {
  const p = c.plan;
  const status: Record<string, unknown> = {
    privacyStatus: p.publishAt ? "private" : p.privacy,
    selfDeclaredMadeForKids: false,
    containsSyntheticMedia: false,
  };
  if (p.publishAt) status.publishAt = new Date(p.publishAt).toISOString();
  const snippet = { title: p.title, description: p.description, tags: p.tags, categoryId: p.category, defaultLanguage: p.language, defaultAudioLanguage: p.language };
  const paidProductPlacementDetails = { hasPaidProductPlacement: p.paidPlacement };
  const init = await fetch(`${uploadApi}/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${c.token}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-type": videoTypes[extname(p.file).toLowerCase()] ?? "video/*",
      "x-upload-content-length": String(p.size),
    },
    body: JSON.stringify({ snippet, status, paidProductPlacementDetails }),
  });
  const session = init.headers.get("location");
  if (!init.ok || !session) throw new Error(`YouTube did not open the upload: ${init.status} ${apiError(await init.json().catch(() => null))}`);
  const id = await sendFile({ token: c.token, session, plan: p });
  if (!id) throw new Error("YouTube answered without a video id");
  return id;
}

async function setThumbnail(c: { token: string; id: string; image: string }): Promise<void> {
  const res = await fetch(`${uploadApi}/thumbnails/set?videoId=${c.id}&uploadType=media`, {
    method: "POST",
    headers: { authorization: `Bearer ${c.token}`, "content-type": imageTypes[extname(c.image).toLowerCase()] ?? "image/png" },
    body: readFileSync(c.image),
  });
  if (!res.ok) throw new Error(`thumbnail not set: ${res.status} ${apiError(await res.json().catch(() => null))}`);
}

async function auth(): Promise<void> {
  const c = client();
  const server = createServer();
  let redirect = "";
  const code = await new Promise<string>((resolve, reject) => {
    server.on("request", (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/") return void res.writeHead(404).end();
      const got = url.searchParams.get("code");
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(got ? "YouTube autorizado. Ya puedes cerrar esta pestaña." : "Sin autorización.");
      if (got) resolve(got);
      else reject(new Error(`consent refused: ${url.searchParams.get("error") ?? "no code"}`));
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      redirect = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
      const consent = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: c.id, redirect_uri: redirect, response_type: "code", scope: scopes.join(" "), access_type: "offline", prompt: "consent",
      })}`;
      console.log(`Open this page and allow access:\n${consent}`);
      spawn("rundll32", ["url.dll,FileProtocolHandler", consent], { detached: true, stdio: "ignore" }).unref();
    });
  });
  server.close();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const body: unknown = await res.json();
  const refresh = str(body, "refresh_token");
  if (!res.ok || !refresh) throw new Error(`code exchange failed: ${apiError(body)}`);
  const expiry = new Date(Date.now() + Number(field(body, "expires_in") ?? 0) * 1000).toISOString();
  const token = { access_token: str(body, "access_token"), token_type: str(body, "token_type"), refresh_token: refresh, expiry };
  writeFileSync(tokenPath, JSON.stringify(token), { mode: 0o600 });
  console.log(`token saved to ${tokenPath} (scopes: ${str(body, "scope")})`);
}

async function main(): Promise<void> {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      title: { type: "string", default: "" },
      description: { type: "string", default: "" },
      "description-file": { type: "string", default: "" },
      tags: { type: "string", default: "" },
      privacy: { type: "string", default: "private" },
      "publish-at": { type: "string", default: "" },
      lang: { type: "string", default: "en" },
      category: { type: "string", default: gamingCategory },
      thumbnail: { type: "string", default: "" },
      limit: { type: "string", default: "50" },
      json: { type: "boolean", default: false },
      yes: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      "paid-placement": { type: "boolean", default: false },
      kind: { type: "string", default: "short" },
      count: { type: "string", default: "4" },
      after: { type: "string", default: "" },
      at: { type: "string", default: "" },
      date: { type: "string", default: "" },
      receipt: { type: "string", default: "" },
      now: { type: "boolean", default: false },
    },
  });
  const [command, file, image] = positionals;
  if (command === "auth") return auth();
  if (command === "slots") {
    if (v.kind !== "short" && v.kind !== "long") throw new Error("--kind must be short or long");
    const after = v.after ? Date.parse(v.after) : 0;
    if (Number.isNaN(after)) throw new Error(`--after ${v.after} is not a date`);
    const videos = await uploads({ token: await accessToken(), limit: 50 });
    const lead = v.now ? -hour : slotRules[v.kind].lead;
    const slots = freeSlots({ videos, kind: v.kind, count: v.now ? 1 : Number(v.count), after, lead });
    if (!v.now) return void slots.forEach((s) => console.log(s));
    const first = slots[0];
    if (first && Date.parse(first) <= Date.now() + 10 * 60 * 1000) return void console.log(`now ${first}`);
    console.log(`wait ${first ?? "no free slot in 30 days"}`);
    process.exitCode = 3;
    return;
  }
  if (command === "cadence") {
    if (v.kind !== "short" && v.kind !== "long") throw new Error("--kind must be short or long");
    const at = v.at ? Date.parse(v.at) : Date.now();
    if (Number.isNaN(at)) throw new Error(`--at ${v.at} is not a date`);
    const taken = takenTimes(await uploads({ token: await accessToken(), limit: 50 }));
    const problems = cadenceProblems({ taken, kind: v.kind, at });
    if (problems.length === 0) return void console.log(`now ${madridStamp(at)} (${slotLabel(v.kind, at)})`);
    for (const p of problems) console.log(`- ${p}`);
    const next = nextSlotStart({ taken, kind: v.kind, from: at });
    console.log(`next ${next ? `${madridStamp(next)} (${slotLabel(v.kind, next)}): an upload now is scheduled for it` : "no free slot in 4 days"}`);
    process.exitCode = 3;
    return;
  }
  if (command === "grid") {
    const date = v.date || madridParts(Date.now()).date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`--date ${date} is not a day like 2026-11-28`);
    const taken = takenTimes(await uploads({ token: await accessToken(), limit: 50 }));
    console.log(`${date} (Madrid), one video per slot:`);
    for (const kind of ["short", "long"] as const) for (const line of gridLines({ taken, kind, date })) console.log(line);
    return;
  }
  if (command === "thumbcheck" && file) {
    const own = await shortHasThumbnail(file);
    console.log(own ? "custom" : "frame");
    if (!own) process.exitCode = 5;
    return;
  }
  if (command === "thumbnail" && file && image) {
    const token = await accessToken();
    await setThumbnail({ token, id: file, image });
    console.log("thumbnail set");
    const known = readLedger().find((t) => t.id === file)?.kind;
    const length = known ? 0 : seconds(str(field(items(await get({ token, path: "videos", query: { part: "contentDetails", id: file } }), "items")[0], "contentDetails"), "duration"));
    const short = known ? known === "short" : length > 0 && length <= shortSeconds;
    if (!short) return void console.log(known || length > 0 ? "long video: its thumbnail is not checked here" : "YouTube has not measured this video yet: run `bun yt.ts thumbcheck <id>` later if it is a Short");
    if (await settleShortThumbnail({ token, id: file, image })) return void console.log("thumbnail visible");
    console.log("thumbnail not visible: YouTube still shows a frame of the Short. Run this command again later.");
    process.exitCode = 5;
    return;
  }
  if (command === "channel") {
    const ch = await myChannel(await accessToken());
    const s = field(ch, "statistics");
    console.log(`${str(field(ch, "snippet"), "title")} ${str(field(ch, "snippet"), "customUrl")} ${str(ch, "id")}`);
    console.log(`${str(s, "subscriberCount")} subscribers, ${str(s, "videoCount")} videos, ${str(s, "viewCount")} views`);
    return;
  }
  if (command === "list") {
    const videos = await uploads({ token: await accessToken(), limit: Number(v.limit) });
    if (v.json) return void console.log(JSON.stringify(videos, null, 1));
    for (const x of videos) {
      const when = x.publishAt ? `scheduled ${x.publishAt}` : x.privacy;
      console.log(`${x.published.slice(0, 10)}  ${when.padEnd(9)} ${clock(x.seconds).padStart(6)} ${String(x.views).padStart(6)} views ${String(x.likes).padStart(4)} likes  ${x.id}  ${x.title}`);
    }
    return;
  }
  if (command === "upload" && file) {
    if (!existsSync(file)) throw new Error(`missing video ${file}`);
    const receiptPath = v.receipt || `${file}.youtube.json`;
    if (existsSync(receiptPath) && !v.force) throw new Error(`already uploaded, see ${receiptPath} (pass --force to upload again)`);
    const plan: Plan = {
      file,
      size: statSync(file).size,
      title: v.title.trim(),
      description: v["description-file"] ? readFileSync(v["description-file"], "utf8").trim() : v.description,
      tags: v.tags.split(",").map((t) => t.trim()).filter(Boolean),
      privacy: v.privacy,
      publishAt: v["publish-at"],
      language: v.lang,
      category: v.category,
      thumbnail: v.thumbnail,
      paidPlacement: v["paid-placement"],
    };
    if (plan.publishAt) throw new Error("--publish-at is not taken: with --privacy public, yt.ts picks the slot itself (public now, or scheduled for the next free slot). Nothing uploaded.");
    const errors = checkPlan(plan);
    if (errors.length > 0) throw new Error(errors.join("\n"));
    const goesPublic = plan.privacy === "public";
    const kind = fileKind(file);
    const token = await accessToken();
    if (goesPublic) {
      const sent = uploadsLastDay();
      if (sent >= uploadsPerDay) {
        console.log(`cadence:     REFUSED, ${sent} uploads in the last 24 h (the limit is ${uploadsPerDay}, one day of slots). Nothing uploaded; the video waits for a later run.`);
        process.exitCode = 4;
        return;
      }
      const now = Date.now();
      const taken = takenTimes(await uploads({ token, limit: 50 }));
      const problems = cadenceProblems({ taken, kind, at: now });
      if (problems.length === 0) {
        console.log(`cadence:     public now, ${madridStamp(now)} (${slotLabel(kind, now)})`);
      } else {
        const next = nextSlotStart({ taken, kind, from: now + 15 * minute });
        if (!next) {
          console.log(`cadence:     REFUSED, no free ${kind} slot in the next 4 days. Nothing uploaded; the video waits for a later run.`);
          process.exitCode = 4;
          return;
        }
        plan.publishAt = new Date(next).toISOString();
        console.log(`cadence:     the ${kind} slot now is taken (${problems.join("; ")})`);
        console.log(`cadence:     scheduled for ${madridStamp(next)} (${slotLabel(kind, next)}), the next free ${kind} slot`);
      }
    }
    const visibility = plan.publishAt ? `private until ${madridStamp(Date.parse(plan.publishAt))}, then public` : plan.privacy;
    console.log(`file:        ${plan.file} (${(plan.size / 1048576).toFixed(1)} MB)`);
    console.log(`title:       ${plan.title}`);
    console.log(`description: ${plan.description.replaceAll("\n", "\n             ")}`);
    console.log(`tags:        ${plan.tags.join(", ")}`);
    const placement = plan.paidPlacement ? "declares paid promotion" : "no paid promotion";
    console.log(`visibility:  ${visibility}; category ${plan.category}; language ${plan.language}; not made for kids; ${placement}`);
    if (plan.thumbnail) console.log(`thumbnail:   ${plan.thumbnail}`);
    if (!v.yes) return void console.log("dry run: nothing uploaded. Repeat with --yes to upload (the slot is picked again then).");
    const id = await upload({ token, plan });
    const uploadedAt = new Date().toISOString();
    const publishAt = plan.publishAt ? new Date(plan.publishAt).toISOString() : "";
    const receipt = { id, title: plan.title, kind, visibility, publish_at: publishAt, uploaded_at: uploadedAt, thumbnail: "none" };
    writeFileSync(receiptPath, JSON.stringify(receipt, null, 1));
    if (goesPublic) {
      mkdirSync(dirname(ledgerPath), { recursive: true });
      appendFileSync(ledgerPath, `${JSON.stringify({ id, kind, at: publishAt || uploadedAt, uploaded_at: uploadedAt, title: plan.title })}\n`);
    }
    console.log(`uploaded: https://youtu.be/${id}  (studio: https://studio.youtube.com/video/${id}/edit)`);
    console.log(`published_at for the record: ${publishAt || uploadedAt} (write this exact time, never a planned one)`);
    if (publishAt) console.log(`goes public at ${madridStamp(Date.parse(publishAt))}: until then it is private and counts as that slot's video`);
    if (!plan.thumbnail) return;
    const image = plan.thumbnail;
    // A scheduled Short is private, and its public image may not exist until it goes public: a check
    // that fails then is not a failure, and `thumbcheck` after that time decides.
    const unchecked = `set, unchecked until ${publishAt}: run bun yt.ts thumbcheck ${id} after it goes public`;
    const thumbnail = await setThumbnail({ token, id, image })
      .then(async () => {
        if (kind === "long" || (await settleShortThumbnail({ token, id, image }))) return "set";
        return publishAt ? unchecked : "failed: set, but YouTube still shows a frame of the Short";
      })
      .catch((e: unknown) => `failed: ${e instanceof Error ? e.message : String(e)}`);
    writeFileSync(receiptPath, JSON.stringify({ ...receipt, thumbnail }, null, 1));
    console.log(`thumbnail ${thumbnail}`);
    if (thumbnail.startsWith("failed")) process.exitCode = 1;
    return;
  }
  console.log(`usage:
  bun yt.ts channel
  bun yt.ts list [--limit 50] [--json]
  bun yt.ts upload <video> --title "..." [--description-file f.txt | --description "..."] [--tags a,b]
        [--privacy private|unlisted|public] [--lang en]
        [--thumbnail cover.png] [--paid-placement] [--receipt <file.youtube.json>] [--yes] [--force]
        (public: yt.ts picks the slot, public now or scheduled for the next free one; exit code 4
        when no slot is free in 4 days or 12 uploads went out in 24 h)
  bun yt.ts cadence [--kind short|long] [--at 2026-11-24T17:00:00+01:00]   now, or next <slot> (exit code 3)
  bun yt.ts grid [--date 2026-11-28]           the day's slots (9 Short, 3 long) and what took each
  bun yt.ts slots [--kind short|long] [--count 4] [--after 2026-11-24T17:00:00+01:00] [--now]
  bun yt.ts thumbnail <video id> <image.png>   sets it and, for a Short, checks it shows (exit code 5 when not)
  bun yt.ts thumbcheck <short id>              custom, or frame (exit code 5)
  bun yt.ts auth`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
