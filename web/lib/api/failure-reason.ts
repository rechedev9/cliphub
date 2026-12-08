import { BRAND_NAME } from '../product-name.ts';

/** Orchestrator prefix for a demo recorded on an older CS2 build. Retry cannot help. */
export const DEMO_INCOMPATIBLE_PREFIX = 'demo_incompatible:' as const;

/** Stable prefix when CS2 crashes rewinding playdemo to demo tick 0. */
export const UNPLAYABLE_START_PREFIX = 'unplayable_start:' as const;

/** Stable prefix when cs2.exe ran but the capture made no progress. */
const CAPTURE_STALLED_PREFIX = 'capture_stalled:' as const;

/** Stable prefix when CS2 could not reach the Steam client. */
const STEAM_NOT_RUNNING_PREFIX = 'steam_not_running:' as const;
const CS2_RUNNING_PREFIX = 'cs2_running:' as const;
const CS2_ALREADY_RUNNING_PHRASE = 'cs2.exe is already running' as const;

/** Stable prefix when zv-editor ran past its deadline. */
const RENDER_TIMEOUT_PREFIX = 'render_timeout:' as const;

const CANCELLED_PREFIX = 'cancelled:' as const;
const INTERRUPTED_PREFIX = 'interrupted:' as const;
const CAPTURE_INCOMPATIBLE_PREFIX = 'capture_incompatible:' as const;
const CAPTURE_PICTURE_INVALID_PREFIX = 'capture_picture_invalid:' as const;
const HLAE_HOOK_MODULE = 'AfxHookSource2' as const;

/** Parser marker for a client-recorded demo; scan and parse failures carry it after a wrap prefix. */
const POV_DEMO_MARKER = 'pov_demo:' as const;

/** Parser marker for a demo cut before its recording ends, carried like the POV marker. */
const TRUNCATED_DEMO_MARKER = 'truncated_demo:' as const;

/** Editor marker for a program whose game audio is silent, carried after the zv-editor stderr tail. */
const SILENT_AUDIO_MARKER = 'audio_silent:' as const;

/** Stable prefix the orchestrator stamps when a stored capture must be re-recorded. */
const RECORDING_NOT_REUSABLE_PREFIX = 'recording_not_reusable:' as const;

/** Prefix of the web proxy's own refusals (`lib/api/local-request-guard.ts`): the orchestrator never saw the request. */
const LOCAL_API_REFUSAL_PREFIX = 'local API ' as const;
/** A record task a page load sent, refused because its clips went missing: the same card as a refused generate. */
const CAPTURE_REQUIRED_PREFIX = 'capture_required:' as const;

const STUDIO_SESSION_MESSAGE =
  'Studio no aceptó la orden desde esta ventana. Cierra Studio, vuelve a abrirlo y pulsa Reintentar; ' +
  'si sigue fallando, comparte el diagnóstico desde Ajustes.';

/** Latched by the reconcile loop breaker when one automatic re-drive still produced a mismatching render. */
export const MISMATCH_REDRIVE_FAILURE_REASON =
  'El vídeo creado no coincide con las jugadas o los ajustes elegidos para este clip. ' +
  'Reintenta; si vuelve a fallar, elimina el clip y créalo de nuevo.';

/** Shown instead of a capture the reconcile loop would start by itself to apply a stored change; Reintentar starts it. */
export const CHANGE_NOT_APPLIED_REASON =
  'Este vídeo aún no tiene tu último cambio y aplicarlo necesita grabar con CS2. Pulsa Reintentar para grabarlo y montarlo.';

/** A page load's record task the worker refused rather than open CS2. */
export function isCaptureRequired(reason: string | undefined): boolean {
  return reason?.startsWith(CAPTURE_REQUIRED_PREFIX) === true;
}

/** True when compose/render must re-record; re-rendering the stored capture cannot recover. */
export function requiresRecapture(reason: string | undefined): boolean {
  if (reason === undefined || reason.trim() === '') return false;
  if (reason.startsWith(RECORDING_NOT_REUSABLE_PREFIX)) return true;
  return (
    reason.includes('capture_mode must be "real"') ||
    reason.includes('lacks completed POV verification') ||
    reason.includes('capture input fingerprint does not match') ||
    reason.includes('legacy recording result contains fields from a newer capture contract') ||
    reason.includes('recording result publication is pending')
  );
}

/** How many planned segments were captured before an incompatible demo aborted the run. */
type CapturedCounts = { captured: number; requested: number };

/** Parsed classification of a reel's `failureReason` string. */
export type FailureReason = {
  kind:
    | 'demo-incompatible'
    | 'unplayable-start'
    | 'pov-demo'
    | 'truncated-demo'
    | 'silent-capture'
    | 'recording-not-reusable'
    | 'pov-verification'
    | 'pov-acquisition'
    | 'capture-flake'
    | 'capture-stalled'
    | 'steam-not-running'
    | 'cs2-running'
    | 'render-timeout'
    | 'cancelled'
    | 'interrupted'
    | 'capture-incompatible'
    | 'capture-picture-invalid'
    | 'render-mismatch'
    | 'studio-session'
    | 'generic';
  /** Spanish message the failed-reel card should surface to the user. */
  message: string;
  /** Whether a retry could plausibly resolve the failure. */
  retryCanHelp: boolean;
  /** Populated only for demo-incompatible failures that reported partial capture. */
  counts?: CapturedCounts;
};

export const FAILED_STRIP_LABEL = {
  pipeline: 'Error al preparar el vídeo',
  capture: 'Fallo de captura',
} as const;

export type FailureContext = {
  /** Full Demo plans are regenerated rather than replayed after a stale POV boundary. */
  fullDemo?: boolean;
  fullDemoPlannerVersion?: string;
  /** Job-level scan/parse failure. Generic copy must not mention completing a video or retrying. */
  job?: boolean;
};

const GENERIC_MESSAGE =
  'No se pudo completar el vídeo en este equipo. Reintenta; si vuelve a fallar, comparte el diagnóstico desde Ajustes.';

/** Job-level fallback: the failed partida UI has no retry, only delete / diagnostics. */
export const JOB_GENERIC_FAILURE_MESSAGE =
  'No se pudo procesar esta demo. Elimínala de Partidas o comparte el diagnóstico desde Ajustes.';

/** Job-level capture failure: the demo is fine, the recording is what failed. */
export const JOB_CAPTURE_FAILURE_MESSAGE =
  'La cámara perdió el POV del jugador durante la captura; la demo está bien. ' +
  'Borra esta partida y vuelve a subir la demo para grabarla de nuevo; si se repite, comparte el diagnóstico desde Ajustes.';

/** Job-level stale capture: the stored recording must be redone; nothing says the POV was lost. */
export const JOB_RECAPTURE_FAILURE_MESSAGE =
  `La captura guardada no se puede reutilizar con esta versión de ${BRAND_NAME}; la demo está bien. ` +
  'Borra esta partida y vuelve a subir la demo para grabarla de nuevo; si se repite, comparte el diagnóstico desde Ajustes.';

/** Job-level Steam failure: CS2 could not reach Steam, so nothing was recorded. */
export const JOB_STEAM_NOT_RUNNING_MESSAGE =
  'No se pudo grabar porque CS2 no pudo conectar con Steam; la demo está bien. ' +
  'Abre Steam con tu sesión iniciada (si ya estaba abierto, reinícialo sin ejecutarlo como administrador), ' +
  'borra esta partida y vuelve a subir la demo para grabarla de nuevo.';

/** Job-level stall: the watchdog stopped a CS2 that made no capture progress. */
export const JOB_CAPTURE_STALLED_MESSAGE =
  `CS2 dejó de avanzar durante la captura y ${BRAND_NAME} lo cerró; la demo está bien. ` +
  'Comprueba que Steam está abierto, borra esta partida y vuelve a subir la demo para grabarla de nuevo; ' +
  'si se repite, comparte el diagnóstico desde Ajustes.';

export const JOB_CS2_RUNNING_MESSAGE =
  'No se pudo grabar porque CS2 ya estaba abierto; la demo está bien. ' +
  'Cierra Counter-Strike 2, borra esta partida y vuelve a subir la demo para grabarla de nuevo.';

export const JOB_CANCELLED_MESSAGE =
  'Cancelaste este trabajo porque no avanzaba; la demo está bien. ' +
  'Bórrala de Partidas y vuelve a subirla para empezar de nuevo; si se repite, comparte el diagnóstico desde Ajustes.';

/** Eyebrow for a failed partida that is not a capture failure. */
export const JOB_FAILED_TITLE = 'La demo no se pudo procesar';

const INTERRUPTED_MESSAGE = 'Studio se cerró durante el render. Reintenta.';

const JOB_INTERRUPTED_MESSAGE =
  'Studio se cerró mientras trabajaba en esta partida; la demo está bien. ' +
  'Borra esta partida y vuelve a subir la demo para procesarla de nuevo.';

const JOB_INTERRUPTED_TITLE = 'Studio se cerró a mitad del trabajo';

const CAPTURE_INCOMPATIBLE_MESSAGE = 'CS2 se actualizó. Reinicia Studio para descargar HLAE nuevo.';

const CAPTURE_PICTURE_INVALID_MESSAGE =
  'CS2 grabó una imagen en negro o congelada en una o más jugadas tras reintentarlo. ' +
  'Cierra superposiciones externas (overlay de Discord, GeForce Experience o RivaTuner) y reintenta; ' +
  'si se repite, comparte el diagnóstico desde Ajustes.';

export const JOB_CAPTURE_PICTURE_INVALID_MESSAGE =
  'CS2 grabó una imagen en negro o congelada durante la captura; la demo está bien. ' +
  'Cierra superposiciones externas (Discord, GeForce Experience o RivaTuner), borra esta partida y vuelve a subir la demo para grabarla de nuevo; ' +
  'si se repite, comparte el diagnóstico desde Ajustes.';

const CAPTURE_KINDS: ReadonlySet<FailureReason['kind']> = new Set([
  'pov-verification',
  'pov-acquisition',
  'capture-flake',
  'capture-stalled',
  'steam-not-running',
  'cs2-running',
  'recording-not-reusable',
  'silent-capture',
  'capture-incompatible',
  'capture-picture-invalid',
]);

const DEMO_INCOMPATIBLE_MESSAGE =
  'Esta demo se grabó en una versión antigua de CS2 y el cliente actual no puede reproducirla. ' +
  'Reintentar no lo arreglará: usa una demo jugada después del último parche.';

/** Failure-reason substring that distinguishes a demo that stops before the end. */
const DEMO_PLAYBACK_ENDED_PHRASE = 'playback stops before every protected segment completes';

const DEMO_PLAYBACK_ENDED_MESSAGE =
  'La demo termina antes de que todas las jugadas seleccionadas puedan grabarse. ' +
  'Reintentar no lo arreglará: usa una demo que llegue al final de las jugadas seleccionadas.';

const UNPLAYABLE_START_MESSAGE =
  'CS2 se cierra al rebobinar esta demo al tick 0, antes de la primera ronda. ' +
  'No relances CS2: no es un fallo de POV ni de HLAE.';

// The watchdog fires before playback starts and on a capture that froze mid-way, and it already stopped CS2.
const CAPTURE_STALLED_MESSAGE =
  `CS2 dejó de avanzar (no empezó a reproducir la demo o se quedó congelado) y ${BRAND_NAME} lo cerró. ` +
  'Comprueba que Steam está abierto y reintenta.';

const STEAM_NOT_RUNNING_MESSAGE =
  'CS2 no pudo conectar con Steam. Abre Steam con tu sesión iniciada y reintenta; ' +
  `si ya estaba abierto, ciérralo del todo, vuelve a abrirlo y no ejecutes Steam ni ${BRAND_NAME} como administrador.`;

const CS2_RUNNING_MESSAGE =
  'Cierra CS2 para grabar. Studio necesita abrir Counter-Strike 2 por su cuenta; ciérralo del todo y reintenta.';

const CANCELLED_MESSAGE =
  'Cancelaste este trabajo porque no avanzaba. Reintenta; si vuelve a quedarse parado, comparte el diagnóstico desde Ajustes.';

const RENDER_TIMEOUT_MESSAGE =
  'El vídeo tardó más de lo previsto en este equipo. Reintenta con Studio en primer plano y sin otros programas pesados.';

export const POV_DEMO_MESSAGE =
  'Esta demo es POV: la grabó un jugador desde su propio juego y CS2 no deja fijar la cámara en ningún jugador. ' +
  'Usa la demo GOTV de la partida: descárgala desde CS2 (Ver > Tus partidas), FACEIT o HLTV.';

/** Why a demo cut short is refused, wherever Studio meets one: import, scan or job. */
export const TRUNCATED_DEMO_MESSAGE =
  'La demo está incompleta: el archivo se corta antes del final de la partida. Vuelve a descargarla entera y cárgala de nuevo.';

// Not a retry: the render would reuse the same silent capture, and an automatic recapture could loop.
export const SILENT_CAPTURE_MESSAGE =
  'CS2 grabó la partida sin sonido. Comprueba que oyes el juego al ver una demo en CS2 (volumen principal y dispositivo de salida), ' +
  'borra esta partida y vuelve a subir la demo para grabarla de nuevo.';

const RECORDING_NOT_REUSABLE_MESSAGE =
  `La captura guardada no es reutilizable con esta versión de ${BRAND_NAME}. ` +
  'Reintenta: se volverá a grabar la POV con el contrato actual.';

const POV_VERIFICATION_MESSAGE =
  `${BRAND_NAME} perdió el POV al terminar una ronda. La demo sigue intacta, pero este plan no es reutilizable: ` +
  'vuelve a preparar la demo para generar sus rondas con el contrato actual.';

const POV_ACQUISITION_MESSAGE =
  'No se pudo fijar la cámara al jugador antes de grabar la ronda. Vuelve a preparar el vídeo para reservar tiempo al POV tras reaparecer; reintentar el mismo plan puede repetir el fallo.';

const CAPTURE_FLAKE_MESSAGE =
  'La cámara perdió el POV durante la captura. Reintentar vuelve a grabar al jugador elegido; si se repite, comparte el diagnóstico desde Ajustes.';

const OBSERVER_DRIFT_PHRASE = 'drifted from';
const OBSERVER_MISMATCH_PHRASE = 'does not match';
const OBSERVER_TARGET_PHRASE = 'observer target';

// Matches the orchestrator's "; captured N/M segments before the failure" clause.
const CAPTURED_CLAUSE = /captured\s+(\d+)\/(\d+)\s+segments/i;

function capturedSentence(counts: CapturedCounts): string {
  return ` Se capturaron ${counts.captured} de ${counts.requested} jugadas antes del fallo y siguen disponibles.`;
}

function genericFailure(context: FailureContext): FailureReason {
  if (context.job) {
    return { kind: 'generic', message: JOB_GENERIC_FAILURE_MESSAGE, retryCanHelp: false };
  }
  return { kind: 'generic', message: GENERIC_MESSAGE, retryCanHelp: true };
}

/** Classifies `failureReason` into a Spanish card message. Pure; the card does not parse the raw string. */
export function parseFailureReason(reason: string | undefined, context: FailureContext = {}): FailureReason {
  const failure = classifyFailureReason(reason, context);
  // A failed partida offers delete and diagnostics only, so its copy must not promise a retry.
  if (context.job && failure.retryCanHelp) {
    let message = JOB_GENERIC_FAILURE_MESSAGE;
    if (failure.kind === 'capture-flake') message = JOB_CAPTURE_FAILURE_MESSAGE;
    else if (failure.kind === 'recording-not-reusable') message = JOB_RECAPTURE_FAILURE_MESSAGE;
    else if (failure.kind === 'steam-not-running') message = JOB_STEAM_NOT_RUNNING_MESSAGE;
    else if (failure.kind === 'capture-stalled') message = JOB_CAPTURE_STALLED_MESSAGE;
    else if (failure.kind === 'cs2-running') message = JOB_CS2_RUNNING_MESSAGE;
    else if (failure.kind === 'cancelled') message = JOB_CANCELLED_MESSAGE;
    else if (failure.kind === 'interrupted') message = JOB_INTERRUPTED_MESSAGE;
    else if (failure.kind === 'capture-picture-invalid') message = JOB_CAPTURE_PICTURE_INVALID_MESSAGE;
    return { ...failure, message, retryCanHelp: false };
  }
  return failure;
}

/** Row eyebrow for a failed partida: capture failures are not a broken demo. */
export function jobFailureTitle(reason: string | undefined): string {
  const kind = parseFailureReason(reason, { job: true }).kind;
  if (kind === 'interrupted') return JOB_INTERRUPTED_TITLE;
  if (CAPTURE_KINDS.has(kind)) return FAILED_STRIP_LABEL.capture;
  return JOB_FAILED_TITLE;
}

function classifyFailureReason(reason: string | undefined, context: FailureContext): FailureReason {
  if (reason === undefined || reason.trim() === '') {
    return genericFailure(context);
  }

  if (reason.startsWith(LOCAL_API_REFUSAL_PREFIX)) {
    return { kind: 'studio-session', message: STUDIO_SESSION_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(INTERRUPTED_PREFIX)) {
    return { kind: 'interrupted', message: INTERRUPTED_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(CAPTURE_INCOMPATIBLE_PREFIX) || reason.includes(HLAE_HOOK_MODULE)) {
    return { kind: 'capture-incompatible', message: CAPTURE_INCOMPATIBLE_MESSAGE, retryCanHelp: false };
  }

  if (reason.startsWith(CAPTURE_PICTURE_INVALID_PREFIX)) {
    return { kind: 'capture-picture-invalid', message: CAPTURE_PICTURE_INVALID_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(UNPLAYABLE_START_PREFIX)) {
    return { kind: 'unplayable-start', message: UNPLAYABLE_START_MESSAGE, retryCanHelp: false };
  }

  if (reason.startsWith(STEAM_NOT_RUNNING_PREFIX)) {
    return { kind: 'steam-not-running', message: STEAM_NOT_RUNNING_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(CAPTURE_STALLED_PREFIX)) {
    return { kind: 'capture-stalled', message: CAPTURE_STALLED_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(CS2_RUNNING_PREFIX) || reason.includes(CS2_ALREADY_RUNNING_PHRASE)) {
    return { kind: 'cs2-running', message: CS2_RUNNING_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(CANCELLED_PREFIX)) {
    return { kind: 'cancelled', message: CANCELLED_MESSAGE, retryCanHelp: true };
  }

  if (reason.startsWith(RENDER_TIMEOUT_PREFIX)) {
    return { kind: 'render-timeout', message: RENDER_TIMEOUT_MESSAGE, retryCanHelp: true };
  }

  if (reason.includes(POV_DEMO_MARKER)) {
    return { kind: 'pov-demo', message: POV_DEMO_MESSAGE, retryCanHelp: false };
  }

  if (reason.includes(TRUNCATED_DEMO_MARKER)) {
    return { kind: 'truncated-demo', message: TRUNCATED_DEMO_MESSAGE, retryCanHelp: false };
  }

  if (reason.includes(SILENT_AUDIO_MARKER)) {
    return { kind: 'silent-capture', message: SILENT_CAPTURE_MESSAGE, retryCanHelp: false };
  }

  // Client-minted and already user-facing Spanish: surface it verbatim.
  if (reason === MISMATCH_REDRIVE_FAILURE_REASON || reason === CHANGE_NOT_APPLIED_REASON) {
    return { kind: 'render-mismatch', message: reason, retryCanHelp: true };
  }
  if (isCaptureRequired(reason)) {
    return { kind: 'render-mismatch', message: CHANGE_NOT_APPLIED_REASON, retryCanHelp: true };
  }

  if (reason.startsWith(DEMO_INCOMPATIBLE_PREFIX)) {
    const baseMessage = reason.includes(DEMO_PLAYBACK_ENDED_PHRASE)
      ? DEMO_PLAYBACK_ENDED_MESSAGE
      : DEMO_INCOMPATIBLE_MESSAGE;
    const match = CAPTURED_CLAUSE.exec(reason);
    if (match === null) {
      return { kind: 'demo-incompatible', message: baseMessage, retryCanHelp: false };
    }

    const counts: CapturedCounts = { captured: Number(match[1]), requested: Number(match[2]) };
    return {
      kind: 'demo-incompatible',
      message: baseMessage + capturedSentence(counts),
      retryCanHelp: false,
      counts,
    };
  }

  if (context.fullDemo && context.fullDemoPlannerVersion === 'full-demo-editorial-v1') {
    return { kind: 'pov-acquisition', message: POV_ACQUISITION_MESSAGE, retryCanHelp: false };
  }

  if (requiresRecapture(reason)) {
    return { kind: 'recording-not-reusable', message: RECORDING_NOT_REUSABLE_MESSAGE, retryCanHelp: true };
  }

  if (context.fullDemo && (
    reason.includes('pov_acquisition_failed:') ||
    reason.includes('full_demo_plan_stale') ||
    (reason.includes(OBSERVER_TARGET_PHRASE) && reason.includes('before record-start-'))
  )) {
    return { kind: 'pov-acquisition', message: POV_ACQUISITION_MESSAGE, retryCanHelp: false };
  }

  if (context.fullDemo && (reason.includes('observer target remained unknown during') || reason.includes('observer target or first-person mode unknown during'))) {
    return { kind: 'pov-verification', message: POV_VERIFICATION_MESSAGE, retryCanHelp: false };
  }

  if (
    reason.includes(OBSERVER_TARGET_PHRASE) &&
    (reason.includes(OBSERVER_DRIFT_PHRASE) || reason.includes(OBSERVER_MISMATCH_PHRASE))
  ) {
    return { kind: 'capture-flake', message: CAPTURE_FLAKE_MESSAGE, retryCanHelp: true };
  }

  return genericFailure(context);
}
