import { JOB_WAIT_TIMEOUT_CODE, SERVICE_UNAVAILABLE_CODE } from './api/types.ts';
import { MUTATION_CAPABILITY_ERROR } from './api/local-request-guard.ts';
import { POV_DEMO_MESSAGE, TRUNCATED_DEMO_MESSAGE } from './api/failure-reason.ts';
import { BRAND_NAME } from './product-name.ts';
import { formatBytes } from './storage.ts';

export const DEMO_SERVICE_OFFLINE_HINT =
  `${BRAND_NAME} perdió la conexión interna. Cierra y vuelve a abrir la aplicación.`;
export const DEMO_LIST_FAIL_HINT =
  'No se pudieron cargar tus demos. Recarga o suelta un archivo .dem.';
export const DEMO_SCAN_FAIL_HINT = 'No se pudo escanear esa demo. Prueba con otro archivo .dem.';
export const DEMO_EMPTY_ROSTER_HINT =
  'El escaneo no encontró jugadores en esa demo. ¿Seguro que es una demo de CS2? Prueba con otro archivo .dem.';
export const DEMO_PARSE_FAIL_HINT =
  'No se pudieron analizar las jugadas de ese jugador. Elige otro.';

/** Why a scan failed, in words the user can act on; keyed by the failure cause. */
function slowPcHint(work: string, retry: string): string {
  return `El ${work} superó dos veces el tiempo máximo: este equipo va justo para esta demo. Cierra los programas pesados (juegos, navegador con muchas pestañas) y ${retry}.`;
}

export const DEMO_SCAN_HINTS = {
  csgo: `Esa demo es de CS:GO. ${BRAND_NAME} solo lee demos de CS2.`,
  notDemo:
    'Ese archivo no es una demo de CS2. Si lo renombraste a .dem o la descarga no terminó, vuelve a descargar la demo.',
  unreadable: 'No se pudo descomprimir la demo. Vuelve a descargarla y cárgala de nuevo.',
  truncated: TRUNCATED_DEMO_MESSAGE,
  povDemo: POV_DEMO_MESSAGE,
  incompatible:
    `${BRAND_NAME} no pudo leer esa demo: está dañada o viene de una actualización de CS2 que ${BRAND_NAME} aún no soporta. Vuelve a descargarla; si sigue fallando, escríbenos con tu código de soporte de Ajustes.`,
  tooLarge: 'La demo supera el máximo de 2 GB. Comprueba que sea la demo de un solo mapa.',
  // The scan keeps running server-side; re-uploading would start a duplicate job.
  timeout: 'El escaneo está tardando más de lo normal. Espera un minuto y búscala en la lista de demos cargadas antes de volver a cargarla.',
  slowPc: slowPcHint('escaneo', 'vuelve a cargarla'),
  interrupted: 'Studio se cerró durante el escaneo; la demo está bien. Vuelve a cargarla.',
  session: `La sesión de ${BRAND_NAME} caducó. Recarga la ventana y vuelve a cargar la demo.`,
} as const;

/** Stable codes the orchestrator attaches to a rejected upload or a failed scan job. */
const SCAN_FAILURE_HINTS: Readonly<Record<string, string>> = {
  csgo_demo: DEMO_SCAN_HINTS.csgo,
  not_a_demo: DEMO_SCAN_HINTS.notDemo,
  unreadable_demo: DEMO_SCAN_HINTS.unreadable,
  truncated_demo: DEMO_SCAN_HINTS.truncated,
  demo_incompatible: DEMO_SCAN_HINTS.incompatible,
  pov_demo: DEMO_SCAN_HINTS.povDemo,
  payload_too_large: DEMO_SCAN_HINTS.tooLarge,
  demo_too_large: DEMO_SCAN_HINTS.tooLarge,
  [JOB_WAIT_TIMEOUT_CODE]: DEMO_SCAN_HINTS.timeout,
  parse_timeout: DEMO_SCAN_HINTS.slowPc,
  interrupted: DEMO_SCAN_HINTS.interrupted,
};

export const DEMO_PARSE_HINTS = {
  stillRunning:
    'El análisis sigue en marcha y está tardando más de lo normal. Espera un minuto y ábrelo desde la lista de partidas antes de volver a elegir al jugador.',
  slowPc: slowPcHint('análisis', 'vuelve a elegir al jugador'),
  interrupted: 'Studio se cerró durante el análisis; la demo está bien. Vuelve a elegir al jugador.',
} as const;

const PARSE_JOB_FAILURE_HINTS: Readonly<Record<string, string>> = {
  demo_incompatible: DEMO_SCAN_HINTS.incompatible,
  pov_demo: DEMO_SCAN_HINTS.povDemo,
  truncated_demo: DEMO_SCAN_HINTS.truncated,
  parse_timeout: DEMO_PARSE_HINTS.slowPc,
  interrupted: DEMO_PARSE_HINTS.interrupted,
};

function parseJobHint(err: unknown): string | undefined {
  const code = errorField(err, 'code');
  if (typeof code !== 'string' || !Object.hasOwn(PARSE_JOB_FAILURE_HINTS, code)) return undefined;
  return PARSE_JOB_FAILURE_HINTS[code];
}

function errorField(err: unknown, key: 'code' | 'status' | 'message'): unknown {
  if (typeof err !== 'object' || err === null || !(key in err)) return undefined;
  return (err as Record<typeof key, unknown>)[key];
}

export function isDemoServiceUnavailable(err: unknown): boolean {
  return errorField(err, 'code') === SERVICE_UNAVAILABLE_CODE;
}

export function demoListLoadError(err: unknown): string {
  return isDemoServiceUnavailable(err) ? DEMO_SERVICE_OFFLINE_HINT : DEMO_LIST_FAIL_HINT;
}

/**
 * The scan error the user sees. Every cause used to collapse into
 * DEMO_SCAN_FAIL_HINT ("prueba con otro .dem"), which is wrong advice for a
 * CS:GO demo, a demo newer than the parser, or an expired session.
 */
export function demoScanError(err: unknown, fileBytes?: number): string {
  const message = demoScanCause(err);
  if (message !== DEMO_SCAN_HINTS.tooLarge || fileBytes === undefined) return message;
  return `La demo supera el máximo de 2 GB: el archivo pesa ${formatBytes(fileBytes)}. Comprueba que sea la demo de un solo mapa.`;
}

function demoScanCause(err: unknown): string {
  if (isDemoServiceUnavailable(err)) return DEMO_SERVICE_OFFLINE_HINT;
  const code = errorField(err, 'code');
  if (typeof code === 'string' && Object.hasOwn(SCAN_FAILURE_HINTS, code)) return SCAN_FAILURE_HINTS[code] as string;
  const status = errorField(err, 'status');
  if (status === 413) return DEMO_SCAN_HINTS.tooLarge;
  if (status === 403 && errorField(err, 'message') === MUTATION_CAPABILITY_ERROR) return DEMO_SCAN_HINTS.session;
  return DEMO_SCAN_FAIL_HINT;
}

export function demoParseError(err: unknown): string {
  if (isDemoServiceUnavailable(err)) return DEMO_SERVICE_OFFLINE_HINT;
  if (errorField(err, 'code') === JOB_WAIT_TIMEOUT_CODE) return DEMO_PARSE_HINTS.stillRunning;
  return parseJobHint(err) ?? DEMO_PARSE_FAIL_HINT;
}

export const DEMO_SERIES_PARSE_FAIL_HINT = 'No se pudo analizar este mapa.';

/**
 * One series map's parse failure. A failed job's error carries the worker's raw
 * English failure_reason as its message, so only its code reaches the user.
 */
export function demoSeriesParseError(err: unknown): string {
  if (isDemoServiceUnavailable(err)) return DEMO_SERVICE_OFFLINE_HINT;
  return parseJobHint(err) ?? DEMO_SERIES_PARSE_FAIL_HINT;
}
