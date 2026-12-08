import { customHudTheme } from './custom-hud.ts';
import { apiFetch } from './api/edition-fetch.ts';
import { serverError } from './human-error.ts';
import type { OverlayLanguage } from './overlay-language.ts';

/** Mirrors hudthemes.Style: a nil radius keeps the base design's shape. */
export type HudStyle = { name: string; ct: string; t: string; background: string; radius?: number };
/** Mirrors hudthemes.Theme: a catalog design (base) copied with the user's style. */
export type UserHudTheme = HudStyle & { id: string; base: string };
/** Mirrors customhud.Options, the composition switches of overlays.hud_options. */
export type HudOptions = { compact_header?: boolean; hide_loadout?: boolean; round_win_banner?: boolean; win_probability?: boolean };
/** Mirrors customhud.Teams: names by the side each team started on. */
export type HudTeamNames = { ct_start?: string; t_start?: string };

export const HUD_THEMES_API = '/api/full-demo/hud-themes';
export const HUD_THEME_EXPORT_VERSION = '1.0';
export const MAX_HUD_THEME_NAME = 40;
export const MAX_HUD_THEME_AUTHOR = 40;
export const MAX_HUD_THEME_DESCRIPTION = 160;
export const MAX_HUD_RADIUS = 15;
export const MAX_HUD_TEAM_NAME = 32;

export type HudThemeExport = HudStyle & { schema_version: string; base: string };
export type CommunityHudTheme = HudStyle & {
  id: string;
  slug: string;
  base: string;
  author: string;
  description: string;
  status: string;
  created_at: string;
  approved_at?: string;
};
export type CommunityHudGallery = {
  status: 'ok' | 'disabled' | 'unavailable';
  themes: CommunityHudTheme[];
  total: number;
  page: number;
  pages: number;
};
const COLOR = /^[0-9A-F]{6}$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isHudStyle(value: unknown): value is HudStyle {
  if (!record(value)) return false;
  const { name, ct, t, background, radius } = value;
  return typeof name === 'string' && name.trim() !== '' && [...name].length <= MAX_HUD_THEME_NAME
    && [ct, t, background].every((color) => typeof color === 'string' && COLOR.test(color))
    && (radius === undefined || (typeof radius === 'number' && Number.isInteger(radius) && radius >= 0 && radius <= MAX_HUD_RADIUS));
}

export function isHudOptions(value: unknown): value is HudOptions {
  return record(value) && Object.entries(value).every(([key, flag]) => ['compact_header', 'hide_loadout', 'round_win_banner', 'win_probability'].includes(key) && typeof flag === 'boolean');
}

export function isHudTeamNames(value: unknown): value is HudTeamNames {
  return record(value) && Object.entries(value).every(([key, name]) => ['ct_start', 't_start'].includes(key)
    && typeof name === 'string' && name === name.trim() && [...name].length <= MAX_HUD_TEAM_NAME);
}

function isUserHudTheme(value: unknown): value is UserHudTheme {
  return record(value) && typeof value.id === 'string' && UUID.test(value.id) && typeof value.base === 'string' && customHudTheme(value.base) !== undefined && isHudStyle(value);
}

export function isHudThemeExport(value: unknown): value is HudThemeExport {
  return record(value)
    && value.schema_version === HUD_THEME_EXPORT_VERSION
    && typeof value.base === 'string'
    && customHudTheme(value.base) !== undefined
    && isHudStyle(value);
}

export function isCommunityHudTheme(value: unknown): value is CommunityHudTheme {
  return record(value)
    && typeof value.id === 'string'
    && typeof value.slug === 'string'
    && typeof value.base === 'string'
    && customHudTheme(value.base) !== undefined
    && typeof value.author === 'string'
    && typeof value.description === 'string'
    && typeof value.status === 'string'
    && typeof value.created_at === 'string'
    && isHudStyle(value);
}

export function hudThemeExportPayload(base: string, style: HudStyle): HudThemeExport {
  return { schema_version: HUD_THEME_EXPORT_VERSION, base, ...hudStyleOf(style) };
}

export function parseHudThemeExportJson(raw: string): HudThemeExport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('El texto no es un JSON válido.');
  }
  if (!record(parsed)) throw new Error('El JSON debe ser un objeto de tema de HUD.');
  if (parsed.schema_version !== HUD_THEME_EXPORT_VERSION) {
    throw new Error(`La versión del formato debe ser "${HUD_THEME_EXPORT_VERSION}".`);
  }
  if (typeof parsed.base !== 'string' || customHudTheme(parsed.base.trim()) === undefined) {
    throw new Error('El campo base debe ser un diseño válido del catálogo.');
  }
  const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  const ct = typeof parsed.ct === 'string' ? hudColor(parsed.ct.trim()) : '';
  const t = typeof parsed.t === 'string' ? hudColor(parsed.t.trim()) : '';
  const background = typeof parsed.background === 'string' ? hudColor(parsed.background.trim()) : '';
  const radius = parsed.radius === undefined ? undefined : parsed.radius;
  const candidate: unknown = {
    schema_version: HUD_THEME_EXPORT_VERSION,
    base: parsed.base.trim(),
    name,
    ct,
    t,
    background,
    ...(radius === undefined ? {} : { radius }),
  };
  if (!isHudThemeExport(candidate)) {
    throw new Error('El JSON del tema tiene un nombre, color hex o radio no válidos.');
  }
  return candidate;
}

export function hudThemeFilename(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug === '' ? 'hud-theme.json' : `hud-theme-${slug}.json`;
}

/** Only the style fields, so a theme's id and dates never reach a plan. */
export function hudStyleOf(theme: HudStyle): HudStyle {
  return { name: theme.name, ct: theme.ct, t: theme.t, background: theme.background, ...(theme.radius === undefined ? {} : { radius: theme.radius }) };
}

export function sameHudStyle(a: HudStyle | undefined, b: HudStyle | undefined): boolean {
  return a !== undefined && b !== undefined && a.name === b.name && a.ct === b.ct && a.t === b.t && a.background === b.background && a.radius === b.radius;
}

/** A first copy of a catalog design: its colours and shape, a new name. */
export function duplicateStyle(base: string, current?: HudStyle): HudStyle {
  if (current) return { ...hudStyleOf(current), name: copyName(current.name) };
  const theme = customHudTheme(base);
  return { name: copyName(theme?.name ?? 'Tema'), ct: theme?.ct ?? '42C9E8', t: theme?.t ?? 'FFB32C', background: theme?.background ?? '101927' };
}

function copyName(name: string): string {
  return [...`${name} (copia)`].slice(0, MAX_HUD_THEME_NAME).join('');
}

/** `#aabbcc` from a colour input becomes the catalog's `AABBCC`. */
export function hudColor(input: string): string {
  return input.replace(/^#/, '').toUpperCase();
}

/** Without the switches, names or a style the static catalog preview is the same picture. */
export function needsDrawnPreview(style: HudStyle | undefined, options: HudOptions | undefined, names: HudTeamNames | undefined): boolean {
  return style !== undefined || Object.values(options ?? {}).some(Boolean) || Object.values(names ?? {}).some((name) => name !== '');
}

/** The orchestrator draws the example scene with the same renderer as the video. */
export function hudPreviewUrl({ base, style, options, names }: { base: string; style?: HudStyle; options?: HudOptions; names?: HudTeamNames }): string {
  const query = new URLSearchParams({ base });
  if (style) {
    query.set('ct', style.ct); query.set('t', style.t); query.set('background', style.background);
    if (style.radius !== undefined) query.set('radius', String(style.radius));
  }
  if (options?.compact_header) query.set('compact_header', '1');
  if (options?.hide_loadout) query.set('hide_loadout', '1');
  if (options?.round_win_banner) query.set('round_win_banner', '1');
  if (options?.win_probability) query.set('win_probability', '1');
  if (names?.ct_start) query.set('ct_name', names.ct_start);
  if (names?.t_start) query.set('t_name', names.t_start);
  return `${HUD_THEMES_API}/preview?${query.toString()}`;
}

/** The 9:16 Short band (scoreboard and alive counts) drawn by the same renderer as the video. */
export function verticalHudPreviewUrl(base: string, language?: OverlayLanguage): string {
  const query = new URLSearchParams({ base, vertical: '1' });
  if (language === 'en') query.set('language', language);
  return `${HUD_THEMES_API}/preview?${query.toString()}`;
}

async function call(path: string, init?: RequestInit): Promise<unknown> {
  const response = await apiFetch(path, { cache: 'no-store', ...init });
  const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (record(body) && body.code === 'hud_theme_limit') throw new Error('Ya tienes 10 temas, el máximo. Borra uno para crear otro.');
    if (record(body) && body.code === 'community_disabled') throw serverError('La galería de la comunidad está desactivada en esta configuración.', response, body.code);
    if (record(body) && body.code === 'community_unavailable') throw serverError('No se pudo conectar con la galería de la comunidad.', response, body.code);
    if (record(body) && body.code === 'rate_limited') throw serverError('Has enviado varios temas hace poco. Espera un momento antes de enviar otro.', response, body.code);
    throw serverError(record(body) && typeof body.error === 'string' ? body.error : 'No se pudo guardar el tema.', response);
  }
  return body;
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

function theme(body: unknown): UserHudTheme {
  if (!isUserHudTheme(body)) throw new Error('Studio devolvió un tema que no se puede leer.');
  return body;
}

export async function listHudThemes(signal?: AbortSignal): Promise<{ themes: UserHudTheme[]; max: number }> {
  const body = await call(HUD_THEMES_API, { signal });
  if (!record(body) || !Array.isArray(body.themes) || typeof body.max !== 'number') throw new Error('Studio devolvió una lista de temas que no se puede leer.');
  return { themes: body.themes.filter(isUserHudTheme), max: body.max };
}

export async function createHudTheme(base: string, style: HudStyle): Promise<UserHudTheme> {
  return theme(await call(HUD_THEMES_API, json('POST', { base, ...hudStyleOf(style) })));
}

export async function updateHudTheme(id: string, style: HudStyle): Promise<UserHudTheme> {
  return theme(await call(`${HUD_THEMES_API}/${encodeURIComponent(id)}`, json('PUT', hudStyleOf(style))));
}

export async function deleteHudTheme(id: string): Promise<void> {
  await call(`${HUD_THEMES_API}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function exportHudTheme(id: string): Promise<HudThemeExport> {
  const body = await call(`${HUD_THEMES_API}/${encodeURIComponent(id)}/export`);
  if (!isHudThemeExport(body)) throw new Error('Studio devolvió un JSON de tema que no se puede leer.');
  return body;
}

export async function importHudTheme(payload: HudThemeExport): Promise<UserHudTheme> {
  return theme(await call(`${HUD_THEMES_API}/import`, json('POST', payload)));
}

export async function listHudGallery(options?: { base?: string; query?: string; page?: number; signal?: AbortSignal }): Promise<CommunityHudGallery> {
  const query = new URLSearchParams();
  if (options?.base) query.set('base', options.base);
  if (options?.query) query.set('q', options.query);
  if (options?.page && options.page > 0) query.set('page', String(options.page));
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const body = await call(`${HUD_THEMES_API}/gallery${suffix}`, { signal: options?.signal });
  if (
    !record(body)
    || (body.status !== 'ok' && body.status !== 'disabled' && body.status !== 'unavailable')
    || !Array.isArray(body.themes)
    || typeof body.total !== 'number'
    || typeof body.page !== 'number'
    || typeof body.pages !== 'number'
  ) {
    throw new Error('Studio devolvió una galería de temas que no se puede leer.');
  }
  return {
    status: body.status,
    themes: body.themes.filter(isCommunityHudTheme),
    total: body.total,
    page: body.page,
    pages: body.pages,
  };
}

export async function shareHudTheme(
  id: string,
  options?: { author?: string; description?: string },
): Promise<CommunityHudTheme> {
  const body = await call(
    `${HUD_THEMES_API}/${encodeURIComponent(id)}/share`,
    json('POST', {
      ...(options?.author ? { author: options.author } : {}),
      ...(options?.description ? { description: options.description } : {}),
    }),
  );
  if (!isCommunityHudTheme(body)) throw new Error('Studio devolvió un envío que no se puede leer.');
  return body;
}
