import type { EditConfig } from './api/types.ts';
import { apiFetch } from './api/edition-fetch.ts';
import { serverError } from './human-error.ts';
import type { OverlayLanguage } from './overlay-language.ts';

/** The three independent card slots of a one-player 9:16 Short. */
export const PLAYER_CARD_SLOTS = [
  { key: 'openingCard', label: 'Apertura' },
  { key: 'endCard', label: 'Tarjeta final' },
  { key: 'coverCard', label: 'Portada' },
] as const;

export type PlayerCardSlot = (typeof PLAYER_CARD_SLOTS)[number]['key'];

/** Mirrors playercard.Unavailable for a Short that follows several players. */
export const MULTI_PLAYER_CARD_REASON = 'Las cartas de jugador son para un Short de un solo jugador, y este sigue a varios.';

/** A template from the catalog the orchestrator serves (internal/playercard). */
export type PlayerCardTemplate = { id: string; name: string; description: string };

export type PlayerCardImage = '' | 'upload' | 'faceit';

export type PlayerCardInfo = {
  templates: PlayerCardTemplate[];
  available: boolean;
  reason: string;
  player: { name: string; image: PlayerCardImage } | null;
};

const PLAYER_CARD_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** A well-formed template id; the orchestrator checks it against its catalog. */
export function isPlayerCardId(value: unknown): value is string {
  return typeof value === 'string' && PLAYER_CARD_ID.test(value);
}

export function hasPlayerCards(edit: EditConfig): boolean {
  return PLAYER_CARD_SLOTS.some((slot) => edit[slot.key] !== undefined);
}

/** The edit with no card in any slot. */
export function withoutPlayerCards(edit: EditConfig): EditConfig {
  if (!hasPlayerCards(edit)) return edit;
  const next: EditConfig = { ...edit };
  for (const slot of PLAYER_CARD_SLOTS) delete next[slot.key];
  return next;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Reads GET /api/demos/{jobId}/player-card; null for a body of another shape. */
export function parsePlayerCardInfo(value: unknown): PlayerCardInfo | null {
  if (typeof value !== 'object' || value === null) return null;
  const templates = Reflect.get(value, 'templates');
  if (!Array.isArray(templates)) return null;
  const catalog: PlayerCardTemplate[] = [];
  for (const entry of templates) {
    if (typeof entry !== 'object' || entry === null) continue;
    const id = Reflect.get(entry, 'id');
    if (isPlayerCardId(id)) catalog.push({ id, name: text(Reflect.get(entry, 'name')) || id, description: text(Reflect.get(entry, 'description')) });
  }
  const player = Reflect.get(value, 'player');
  let card: PlayerCardInfo['player'] = null;
  if (typeof player === 'object' && player !== null) {
    const image = Reflect.get(player, 'image');
    card = { name: text(Reflect.get(player, 'name')), image: image === 'upload' || image === 'faceit' ? image : '' };
  }
  return { templates: catalog, available: Reflect.get(value, 'available') === true, reason: text(Reflect.get(value, 'reason')), player: card };
}

/** The edit with this template in the slot; null empties it. */
export function withPlayerCard(edit: EditConfig, slot: PlayerCardSlot, id: string | null): EditConfig {
  const next: EditConfig = { ...edit };
  if (id === null) delete next[slot];
  else next[slot] = id;
  return next;
}

function cardApi(jobId: string, suffix = ''): string {
  return `/api/demos/${encodeURIComponent(jobId)}/player-card${suffix}`;
}

/** The SVG of the job's card in one template; version changes when the player's image does. */
export function playerCardPreviewUrl({ jobId, templateId, version, language }: { jobId: string; templateId: string; version: number; language?: OverlayLanguage | undefined }): string {
  const english = language === 'en' ? '&language=en' : '';
  return `${cardApi(jobId, '/preview')}?template=${encodeURIComponent(templateId)}${english}&v=${version}`;
}

async function failure(response: Response, fallback: string): Promise<Error> {
  const body: unknown = await response.json().catch(() => null);
  const error = typeof body === 'object' && body !== null ? Reflect.get(body, 'error') : undefined;
  return serverError(typeof error === 'string' && error !== '' ? error : fallback, response);
}

export async function fetchPlayerCardInfo(jobId: string, signal?: AbortSignal): Promise<PlayerCardInfo> {
  const response = await apiFetch(cardApi(jobId), { cache: 'no-store', signal });
  if (!response.ok) throw await failure(response, 'No se pudieron leer las cartas de jugador.');
  const info = parsePlayerCardInfo(await response.json());
  if (info === null) throw new Error('Studio devolvió unas cartas de jugador ilegibles.');
  return info;
}

/** Keeps a PNG or JPG for the job's player: every later card of that player shows it. */
export async function uploadPlayerCardImage(jobId: string, file: File): Promise<void> {
  if (!/\.(png|jpe?g)$/i.test(file.name)) throw new Error('Elige una imagen PNG o JPG.');
  if (file.size === 0 || file.size > 10 * 1024 * 1024) throw new Error('La imagen debe ocupar entre 1 byte y 10 MB.');
  const form = new FormData();
  form.set('image', file);
  const response = await apiFetch(cardApi(jobId, '/image'), { method: 'POST', body: form });
  if (!response.ok) throw await failure(response, 'No se pudo subir la imagen.');
}

export const PLAYER_CARD_SIZES = [
  { id: 'social-4x5', label: 'Social 4:5 (1080×1350)', width: 1080, height: 1350 },
  { id: 'square', label: 'Cuadrada 1:1 (1080×1080)', width: 1080, height: 1080 },
  { id: 'portrait', label: 'Vertical 9:16 (1080×1920)', width: 1080, height: 1920 },
] as const;

export type PlayerCardSize = (typeof PLAYER_CARD_SIZES)[number]['id'];

export type LibraryCardBestRound = {
  round: number;
  delta: number;
  kind?: string;
};

export type LibraryCardMetrics = {
  steamid64: string;
  name: string;
  team?: string;
  role?: string;
  map?: string;
  result?: { own: number; rival: number };
  rounds?: number;
  kills: number;
  deaths: number;
  rating?: number;
  adr?: number;
  kast?: number;
  hs_pct?: number;
  opening_kills?: number;
  opening_deaths?: number;
  utility_damage?: number;
  best_round?: LibraryCardBestRound;
  faceit?: { level?: number; elo?: number };
};

export type LibraryCardPlayerOption = {
  steamid64: string;
  name: string;
  team?: string;
  kills: number;
  deaths: number;
  adr: number;
  rating: number;
};

export type LibraryCardBrand = {
  channel_name?: string;
  logo_data?: string;
};

export type LibraryPlayerCardData = {
  match_id: string;
  template: string;
  size: PlayerCardSize;
  templates: PlayerCardTemplate[];
  card: LibraryCardMetrics;
  players: LibraryCardPlayerOption[];
  image: string;
  image_data?: string;
  brand?: LibraryCardBrand;
  studio_mark: string;
  svg: string;
};

export function playerCardPngUrl({
  jobId,
  templateId,
  size = 'portrait',
  language,
}: {
  jobId: string;
  templateId: string;
  size?: PlayerCardSize | undefined;
  language?: OverlayLanguage | undefined;
}): string {
  const params = new URLSearchParams({ template: templateId, size });
  if (language === 'en') params.set('language', 'en');
  return `${cardApi(jobId, '/png')}?${params.toString()}`;
}

export function libraryPlayerCardPngUrl({
  matchId,
  steamId,
  templateId = 'resumen',
  size = 'social-4x5',
  language,
}: {
  matchId: string;
  steamId?: string | undefined;
  templateId?: string | undefined;
  size?: PlayerCardSize | undefined;
  language?: OverlayLanguage | undefined;
}): string {
  const params = new URLSearchParams({ template: templateId, size });
  if (steamId) params.set('steamid', steamId);
  if (language === 'en') params.set('language', 'en');
  return `/api/library/matches/${encodeURIComponent(matchId)}/player-card/png?${params.toString()}`;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object(value) : null;
}

function optNumber(obj: Record<string, unknown>, key: string): number | undefined {
  const v = Reflect.get(obj, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function optString(obj: Record<string, unknown>, key: string): string | undefined {
  const v = Reflect.get(obj, key);
  return typeof v === 'string' && v !== '' ? v : undefined;
}

function parseTemplatesList(raw: unknown): PlayerCardTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: PlayerCardTemplate[] = [];
  for (const entry of raw) {
    const obj = recordOf(entry);
    if (!obj) continue;
    const id = Reflect.get(obj, 'id');
    if (isPlayerCardId(id)) {
      out.push({ id, name: text(Reflect.get(obj, 'name')) || id, description: text(Reflect.get(obj, 'description')) });
    }
  }
  return out;
}

function parseCardMetrics(raw: unknown): LibraryCardMetrics | null {
  const obj = recordOf(raw);
  if (!obj) return null;
  const resultObj = recordOf(Reflect.get(obj, 'result'));
  const result = resultObj
    ? { own: optNumber(resultObj, 'own') ?? 0, rival: optNumber(resultObj, 'rival') ?? 0 }
    : undefined;
  const bestObj = recordOf(Reflect.get(obj, 'best_round'));
  const bestRound = bestObj && optNumber(bestObj, 'round') !== undefined
    ? {
        round: optNumber(bestObj, 'round') ?? 0,
        delta: optNumber(bestObj, 'delta') ?? 0,
        kind: optString(bestObj, 'kind'),
      }
    : undefined;
  const faceitObj = recordOf(Reflect.get(obj, 'faceit'));
  const faceit = faceitObj
    ? { level: optNumber(faceitObj, 'level'), elo: optNumber(faceitObj, 'elo') }
    : undefined;
  return {
    steamid64: text(Reflect.get(obj, 'steamid64')),
    name: text(Reflect.get(obj, 'name')),
    team: optString(obj, 'team'),
    role: optString(obj, 'role'),
    map: optString(obj, 'map'),
    result,
    rounds: optNumber(obj, 'rounds'),
    kills: optNumber(obj, 'kills') ?? 0,
    deaths: optNumber(obj, 'deaths') ?? 0,
    rating: optNumber(obj, 'rating'),
    adr: optNumber(obj, 'adr'),
    kast: optNumber(obj, 'kast'),
    hs_pct: optNumber(obj, 'hs_pct'),
    opening_kills: optNumber(obj, 'opening_kills'),
    opening_deaths: optNumber(obj, 'opening_deaths'),
    utility_damage: optNumber(obj, 'utility_damage'),
    best_round: bestRound,
    faceit,
  };
}

function parsePlayersList(raw: unknown): LibraryCardPlayerOption[] {
  if (!Array.isArray(raw)) return [];
  const out: LibraryCardPlayerOption[] = [];
  for (const entry of raw) {
    const obj = recordOf(entry);
    if (!obj) continue;
    const steamid64 = text(Reflect.get(obj, 'steamid64'));
    if (!steamid64) continue;
    out.push({
      steamid64,
      name: text(Reflect.get(obj, 'name')) || steamid64,
      team: optString(obj, 'team'),
      kills: optNumber(obj, 'kills') ?? 0,
      deaths: optNumber(obj, 'deaths') ?? 0,
      adr: optNumber(obj, 'adr') ?? 0,
      rating: optNumber(obj, 'rating') ?? 0,
    });
  }
  return out;
}

function parseCardSize(raw: unknown): PlayerCardSize {
  if (raw === 'portrait' || raw === 'social-4x5' || raw === 'square') return raw;
  return 'resumen' === raw ? 'portrait' : 'social-4x5';
}

export function parseLibraryPlayerCard(value: unknown): LibraryPlayerCardData | null {
  const obj = recordOf(value);
  if (!obj) return null;
  const card = parseCardMetrics(Reflect.get(obj, 'card'));
  if (!card) return null;
  const brandObj = recordOf(Reflect.get(obj, 'brand'));
  const brand = brandObj
    ? { channel_name: optString(brandObj, 'channel_name'), logo_data: optString(brandObj, 'logo_data') }
    : undefined;
  return {
    match_id: text(Reflect.get(obj, 'match_id')),
    template: text(Reflect.get(obj, 'template')) || 'resumen',
    size: parseCardSize(Reflect.get(obj, 'size')),
    templates: parseTemplatesList(Reflect.get(obj, 'templates')),
    card,
    players: parsePlayersList(Reflect.get(obj, 'players')),
    image: text(Reflect.get(obj, 'image')),
    image_data: optString(obj, 'image_data'),
    brand,
    studio_mark: text(Reflect.get(obj, 'studio_mark')) || 'ClipHub',
    svg: text(Reflect.get(obj, 'svg')),
  };
}

export async function fetchLibraryPlayerCard({
  matchId,
  steamId,
  templateId = 'resumen',
  size = 'social-4x5',
  language,
  signal,
}: {
  matchId: string;
  steamId?: string | undefined;
  templateId?: string | undefined;
  size?: PlayerCardSize | undefined;
  language?: OverlayLanguage | undefined;
  signal?: AbortSignal | undefined;
}): Promise<LibraryPlayerCardData> {
  const params = new URLSearchParams({ template: templateId, size });
  if (steamId) params.set('steamid', steamId);
  if (language === 'en') params.set('language', 'en');
  const response = await apiFetch(`/api/library/matches/${encodeURIComponent(matchId)}/player-card?${params.toString()}`, {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) throw await failure(response, 'No se pudo cargar la tarjeta de la partida.');
  const parsed = parseLibraryPlayerCard(await response.json());
  if (parsed === null) throw new Error('No se pudo leer la tarjeta de la partida.');
  return parsed;
}

export type DownloadPngResult =
  | { status: 'ok'; blob: Blob }
  | { status: 'renderer_unavailable' };

export async function fetchPlayerCardPngBlob({
  url,
  signal,
}: {
  url: string;
  signal?: AbortSignal | undefined;
}): Promise<DownloadPngResult> {
  const response = await apiFetch(url, { cache: 'no-store', signal });
  if (response.status === 503) {
    const body: unknown = await response.json().catch(() => null);
    const code = typeof body === 'object' && body !== null ? Reflect.get(body, 'code') : undefined;
    if (code === 'overlay_renderer_unavailable') return { status: 'renderer_unavailable' };
  }
  if (!response.ok) throw await failure(response, 'No se pudo generar la tarjeta PNG.');
  return { status: 'ok', blob: await response.blob() };
}

export function triggerPngDownload({ blob, filename }: { blob: Blob; filename: string }): void {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export async function removePlayerCardImage(jobId: string): Promise<void> {
  const response = await apiFetch(cardApi(jobId, '/image'), { method: 'DELETE' });
  if (!response.ok) throw await failure(response, 'No se pudo quitar la imagen.');
}
