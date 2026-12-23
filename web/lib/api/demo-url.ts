import { apiFetch, EditionApiError } from './edition-fetch.ts';
import { SERVICE_UNAVAILABLE_CODE } from './types.ts';

export type DemoUrlImportResult = {
  readonly id: string;
  readonly status: string;
  readonly fileName: string;
};

export class DemoUrlImportError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = 'DemoUrlImportError';
    this.code = code;
    this.status = status;
  }
}

export function validateDemoImportUrl(raw: string): { ok: true; url: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, message: 'Pega el enlace HTTPS de una demo (.dem o .dem.zst).' };
  }
  if (trimmed.length > 4096 || /[\x00-\x20\x7f]/.test(trimmed)) {
    return { ok: false, message: 'El enlace contiene caracteres no válidos.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: 'El enlace no es una URL válida.' };
  }
  if (parsed.protocol !== 'https:' || parsed.hostname === '') {
    return { ok: false, message: 'La URL debe empezar por https://.' };
  }
  return { ok: true, url: trimmed };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const IMPORT_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  demo_url_blocked: 'Por seguridad no se permiten enlaces a direcciones locales o privadas.',
  invalid_demo_url: 'El enlace no es válido. Usa una URL HTTPS directa a una demo .dem o .dem.zst.',
  demo_too_large: 'La demo supera el máximo de 2 GB. Comprueba que sea la demo de un solo mapa.',
  demo_fetch_failed: 'No se pudo descargar la demo desde esa URL. Comprueba que el enlace siga activo.',
  unreadable_demo: 'No se pudo leer el archivo descargado. Asegúrate de que sea una demo .dem o .dem.zst.',
  not_a_demo: 'El archivo descargado no es una demo de CS2.',
  csgo_demo: 'El archivo es una demo de CS:GO; solo se admiten demos de CS2.',
  truncated_demo: 'La demo descargada está incompleta.',
  [SERVICE_UNAVAILABLE_CODE]: 'El servicio local de Studio no está disponible.',
};

export function demoUrlErrorMessage(error: unknown): string {
  if (error instanceof DemoUrlImportError) {
    return IMPORT_ERROR_MESSAGES[error.code] ?? error.message;
  }
  return error instanceof Error ? error.message : 'No se pudo importar la demo desde esa URL.';
}

export async function importDemoByUrl({
  url,
  targetSteamId,
  seriesId,
}: {
  readonly url: string;
  readonly targetSteamId?: string;
  readonly seriesId?: string;
}): Promise<DemoUrlImportResult> {
  const check = validateDemoImportUrl(url);
  if (!check.ok) {
    throw new DemoUrlImportError(check.message, 'invalid_demo_url', 400);
  }

  const payload: Record<string, string> = { url: check.url };
  if (targetSteamId !== undefined && targetSteamId.trim() !== '') {
    payload.target_steamid = targetSteamId.trim();
  }
  if (seriesId !== undefined && seriesId.trim() !== '') {
    payload.series_id = seriesId.trim();
  }

  let res: Response;
  try {
    res = await apiFetch('/api/demos/import-url', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (err instanceof EditionApiError) throw err;
    throw new DemoUrlImportError(
      `No se pudo conectar con Studio: ${String(err)}`,
      SERVICE_UNAVAILABLE_CODE,
      503,
    );
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const code = isRecord(body) && typeof body.code === 'string' ? body.code : `http_${res.status}`;
    const message = isRecord(body) && typeof body.error === 'string'
      ? body.error
      : `Error al importar la demo (HTTP ${res.status})`;
    throw new DemoUrlImportError(IMPORT_ERROR_MESSAGES[code] ?? message, code, res.status);
  }

  if (!isRecord(body) || typeof body.id !== 'string' || typeof body.status !== 'string') {
    throw new DemoUrlImportError('Respuesta inesperada al importar la demo.', 'invalid_response', 502);
  }

  return {
    id: body.id,
    status: body.status,
    fileName: typeof body.file_name === 'string' ? body.file_name : '',
  };
}
