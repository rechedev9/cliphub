import { apiFetch, EditionApiError } from '../api/edition-fetch.ts';
import { FACEIT_CODES } from '../api/faceit.ts';
import {
  CAPTURE_REQUIRED_CODE,
  FACEIT_NOT_CONFIGURED_CODE,
  GENERATE_WORK_ACTIVE_CODE,
  JOB_WAIT_TIMEOUT_CODE,
  NOT_CONFIGURED_CODE,
  SERVICE_UNAVAILABLE_CODE,
  STEAM_CODES,
} from '../api/types.ts';
import { currentEdition, type Edition } from '../edition-routes.ts';
import { humanErrorText } from '../human-error.ts';
import { NOT_FOUND_HINT, offlineMessage, RETRY_HINT } from '../load-error.ts';

export interface NormalizedApiError {
  readonly code: string;
  readonly status: number | null;
  readonly message: string;
  readonly retryable: boolean;
  readonly offline: boolean;
  readonly editionBlocked: boolean;
}

export interface NormalizeApiErrorOptions {
  readonly lead?: string;
  readonly codes?: Readonly<Record<string, string>>;
  readonly edition?: Edition;
}

const DEFAULT_LEAD = 'No se pudo completar la operación.';

const KNOWN_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  [NOT_CONFIGURED_CODE]: 'Esta función todavía no está configurada en este PC.',
  [FACEIT_NOT_CONFIGURED_CODE]: 'La integración de FACEIT no está configurada.',
  [FACEIT_CODES.unauthorized]: 'La clave de FACEIT no es válida o ha caducado.',
  [FACEIT_CODES.rateLimited]: 'FACEIT ha limitado temporalmente las peticiones. Espera unos segundos.',
  [FACEIT_CODES.unavailable]: 'FACEIT no está disponible ahora mismo. Inténtalo de nuevo en un momento.',
  [FACEIT_CODES.invalidResponse]: 'FACEIT devolvió una respuesta que no se puede leer.',
  [GENERATE_WORK_ACTIVE_CODE]: 'Ya hay otro render o captura en curso. Espera a que termine.',
  [CAPTURE_REQUIRED_CODE]: 'Hace falta capturar la demo con CS2 antes de renderizar este vídeo.',
  [JOB_WAIT_TIMEOUT_CODE]: 'El servicio local está tardando más de lo normal. Vuelve a comprobar en unos segundos.',
  [STEAM_CODES.credentialsRequired]: 'Se necesitan credenciales de Steam para descargar esta demo.',
  [STEAM_CODES.historyNotConfigured]: 'Configura primero tu cuenta de Steam en Ajustes.',
  [STEAM_CODES.needKnownCode]: 'Pega primero un código de partida CSGO- conocido para iniciar el historial.',
  [STEAM_CODES.demoUnavailable]: 'La demo ya no está disponible en los servidores de Valve.',
  [STEAM_CODES.accountInvalid]: 'Revisa los datos de tu cuenta de Steam en Ajustes.',
  [STEAM_CODES.invalidShareCode]: 'El código de partida CSGO- no es válido.',
};

const NON_RETRYABLE_CODES: ReadonlySet<string> = new Set([
  'edition_blocked',
  'aborted',
  NOT_CONFIGURED_CODE,
  FACEIT_NOT_CONFIGURED_CODE,
  FACEIT_CODES.unauthorized,
  CAPTURE_REQUIRED_CODE,
  STEAM_CODES.credentialsRequired,
  STEAM_CODES.historyNotConfigured,
  STEAM_CODES.needKnownCode,
  STEAM_CODES.demoUnavailable,
  STEAM_CODES.accountInvalid,
  STEAM_CODES.invalidShareCode,
]);

const OFFLINE_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

export class StudioApiError extends Error implements NormalizedApiError {
  readonly code: string;
  readonly status: number | null;
  readonly retryable: boolean;
  readonly offline: boolean;
  readonly editionBlocked: boolean;

  constructor(normalized: NormalizedApiError, options?: ErrorOptions) {
    super(normalized.message, options);
    this.name = 'StudioApiError';
    this.code = normalized.code;
    this.status = normalized.status;
    this.retryable = normalized.retryable;
    this.offline = normalized.offline;
    this.editionBlocked = normalized.editionBlocked;
  }
}

function readField(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function readStatus(error: unknown): number | null {
  const status = readField(error, 'status');
  return typeof status === 'number' && Number.isInteger(status) ? status : null;
}

function readCode(error: unknown): string | null {
  const code = readField(error, 'code');
  return typeof code === 'string' && code.trim() !== '' ? code.trim() : null;
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof Error && error.name === 'AbortError';
}

function isNotConfiguredCode(code: string | null): boolean {
  return code === NOT_CONFIGURED_CODE || code === FACEIT_NOT_CONFIGURED_CODE;
}

function computeRetryable(args: {
  code: string;
  status: number | null;
  offline: boolean;
  editionBlocked: boolean;
  aborted: boolean;
}): boolean {
  if (args.editionBlocked || args.aborted || NON_RETRYABLE_CODES.has(args.code)) return false;
  if (args.offline) return true;
  if (args.status === 408 || args.status === 429) return true;
  if (args.status !== null && args.status >= 400 && args.status < 500) return false;
  if (args.status !== null && args.status >= 500) return true;
  return args.code === JOB_WAIT_TIMEOUT_CODE || args.code === FACEIT_CODES.rateLimited || args.code === FACEIT_CODES.unavailable;
}

function resolveUserMessage(args: {
  error: unknown;
  code: string;
  status: number | null;
  offline: boolean;
  editionBlocked: boolean;
  aborted: boolean;
  lead: string;
  codes: Readonly<Record<string, string>>;
  edition: Edition;
}): string {
  if (args.editionBlocked) {
    return 'Esta función solo está disponible en SocialPro Studio de escritorio.';
  }
  if (args.aborted) {
    return 'La operación se canceló.';
  }
  const custom = args.codes[args.code];
  if (custom !== undefined) return custom;
  if (args.offline) {
    return `${args.lead} ${offlineMessage(args.edition)}`;
  }
  const known = KNOWN_ERROR_MESSAGES[args.code];
  if (known !== undefined) return known;
  if (args.status === 404) {
    return `${args.lead} ${NOT_FOUND_HINT}`;
  }
  if (args.status === 409 && args.error instanceof Error && args.error.message.trim() !== '') {
    return args.error.message;
  }
  if (args.status !== null && args.status >= 400 && args.status < 500) {
    return humanErrorText({
      error: args.error,
      lead: args.lead,
      codes: args.codes,
      edition: args.edition,
    });
  }
  if (args.status !== null && args.status >= 500) {
    return `${args.lead} ${RETRY_HINT}`;
  }
  if (args.error instanceof Error && args.error.message.trim() !== '') {
    return args.error.message;
  }
  return `${args.lead} ${RETRY_HINT}`;
}

export function normalizeApiError(
  error: unknown,
  options: NormalizeApiErrorOptions = {},
): NormalizedApiError {
  if (error instanceof StudioApiError && options.lead === undefined && options.codes === undefined && options.edition === undefined) {
    return {
      code: error.code,
      status: error.status,
      message: error.message,
      retryable: error.retryable,
      offline: error.offline,
      editionBlocked: error.editionBlocked,
    };
  }

  const lead = options.lead ?? DEFAULT_LEAD;
  const codes = options.codes ?? {};
  const edition = options.edition ?? currentEdition();

  if (error instanceof EditionApiError) {
    return {
      code: 'edition_blocked',
      status: null,
      message: resolveUserMessage({
        error,
        code: 'edition_blocked',
        status: null,
        offline: false,
        editionBlocked: true,
        aborted: false,
        lead,
        codes,
        edition,
      }),
      retryable: false,
      offline: false,
      editionBlocked: true,
    };
  }

  const aborted = isAbortError(error);
  if (aborted) {
    return {
      code: 'aborted',
      status: null,
      message: 'La operación se canceló.',
      retryable: false,
      offline: false,
      editionBlocked: false,
    };
  }

  const status = readStatus(error);
  const rawCode = readCode(error);
  const networkError = error instanceof TypeError;
  const offline =
    networkError ||
    rawCode === SERVICE_UNAVAILABLE_CODE ||
    (status !== null && OFFLINE_STATUSES.has(status) && !isNotConfiguredCode(rawCode));

  let code = rawCode;
  if (code === null) {
    if (offline) code = SERVICE_UNAVAILABLE_CODE;
    else if (status !== null) code = `http_${status}`;
    else code = 'unknown_error';
  }

  const retryable = computeRetryable({
    code,
    status,
    offline,
    editionBlocked: false,
    aborted: false,
  });

  const message = resolveUserMessage({
    error,
    code,
    status,
    offline,
    editionBlocked: false,
    aborted: false,
    lead,
    codes,
    edition,
  });

  return {
    code,
    status,
    message,
    retryable,
    offline,
    editionBlocked: false,
  };
}

export function toStudioApiError(
  error: unknown,
  options: NormalizeApiErrorOptions = {},
): StudioApiError {
  if (error instanceof StudioApiError && options.lead === undefined && options.codes === undefined && options.edition === undefined) {
    return error;
  }
  return new StudioApiError(normalizeApiError(error, options), { cause: error });
}

export function isStudioApiError(error: unknown): error is StudioApiError {
  return error instanceof StudioApiError;
}

export function isNonRetryableError(error: unknown): boolean {
  return !normalizeApiError(error).retryable;
}

export interface StudioFetchOptions {
  readonly init?: RequestInit;
  readonly error?: NormalizeApiErrorOptions;
}

export async function studioFetch(
  url: string,
  options: StudioFetchOptions = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await apiFetch(url, options.init);
  } catch (error) {
    throw toStudioApiError(error, options.error);
  }
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const bodyError = readField(body, 'error');
    const bodyMessage = readField(body, 'message');
    const bodyCode = readField(body, 'code');
    let rawMessage = `HTTP ${response.status}`;
    if (typeof bodyError === 'string' && bodyError !== '') {
      rawMessage = bodyError;
    } else if (typeof bodyMessage === 'string' && bodyMessage !== '') {
      rawMessage = bodyMessage;
    }
    const err = Object.assign(new Error(rawMessage), {
      status: response.status,
      ...(typeof bodyCode === 'string' ? { code: bodyCode } : {}),
    });
    throw toStudioApiError(err, options.error);
  }
  return response;
}

export async function studioFetchJson(
  url: string,
  options: StudioFetchOptions = {},
): Promise<unknown> {
  const response = await studioFetch(url, options);
  if (response.status === 204) return undefined;
  return response.json();
}
