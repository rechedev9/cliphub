import { offlineMessage } from '../load-error.ts';
import { BRAND_NAME } from '../product-name.ts';

/** Produce-screen empty state when `getMatch` returns nothing (404 / gone from disk). */
export const PRODUCE_MATCH_MISSING = {
  title: 'Partida no encontrada',
  description: 'Esta partida ya no está en este PC. Puede que se haya borrado junto con sus vídeos.',
} as const;

/** Browser titles of the producer route, one per format. */
export const PRODUCE_DOCUMENT_TITLE = { short: 'Nuevo Short', full: 'Nueva demo completa' } as const;

/** Each format is its own flow: the section name, its home copy and its steps. */
export const FLOW_TITLE = { short: 'Short', full: 'Demo completa' } as const;
export const FLOW_HOME_TITLE = { short: 'Un montaje o varios Shorts', full: 'La partida entera, con su vista' } as const;
export const FLOW_HOME_DESCRIPTION = {
  short: 'Elige una demo y un jugador. Junta sus mejores jugadas en un vídeo vertical o crea un Short por jugada.',
  full: 'La partida entera o un resumen con las kills de un jugador, o las mejores jugadas de varios del equipo, en 16:9.',
} as const;
export const FLOW_PRODUCE_CTA = {
  short: { first: 'Crear Short', again: 'Crear otro Short' },
  full: { first: 'Preparar demo completa', again: 'Preparar otra demo completa' },
} as const;

export const PRODUCE_DRAFT_RESET = 'Empezar de cero';

export const PRODUCE_SHORT_TITLE = 'Prepara tu Short';
export const PRODUCE_SHORT_EMPTY_HINT = 'Elige al menos una jugada';
/** The Short draft lives in sessionStorage; the long-video one in localStorage, so it outlives the session. */
export const PRODUCE_SHORT_DRAFT_RESTORED = 'Configuración recuperada de tu última visita en esta sesión.';
export const PRODUCE_SHORT_DRAFT_RESET = PRODUCE_DRAFT_RESET;
export const PRODUCE_SHORT_CTA = 'Crear Short';

/** The 16:9 summary: every kill of one player, or the best moments of several teammates. */
export const PRODUCE_SUMMARY_TITLE = 'Prepara tu resumen';
export const PRODUCE_SUMMARY_CTA = 'Crear resumen';

/** The long videos of one player, by their `?video=` value. */
export const LONG_VIDEO_KIND_LABEL = { partida: 'Partida entera', resumen: 'Resumen', cinematica: 'Cinemática' } as const;
export const PRODUCE_SUMMARY_NO_KILLS = {
  title: 'Sin kills para el resumen',
  description: 'Este jugador no hace ninguna kill en la partida, así que el resumen no tendría jugadas. Prepara la partida entera o elige a otro jugador.',
} as const;

/** Footer line once a producer can create: where it records and where the result lands. */
export const PRODUCE_READY_HINT = `Todo preparado. Al crear, ${BRAND_NAME} grabará en este PC; encontrarás el vídeo en Mis vídeos.`;

/** The long-form flow is "demo completa" everywhere the user reads it; "Full Demo" stays internal. */
export const PRODUCE_FULL_TITLE = 'Prepara tu demo completa';
export const PRODUCE_FULL_DRAFT_RESTORED = 'Configuración recuperada de tu última visita.';
export const PRODUCE_FULL_CTA = 'Crear demo completa';
export const PRODUCE_FULL_QUEUE_CTA = 'Poner demo completa en cola';

/** A poll tick failed while the partida is already on screen: warn, keep the content. */
export const PRODUCE_POLL_ERROR = 'No se pudo actualizar esta partida. Seguimos mostrando los últimos datos cargados.';
export const PRODUCE_POLL_OFFLINE = `${offlineMessage()} Seguimos mostrando los últimos datos cargados.`;

/** `scanned` partida: roster read, no POV picked. Settled, so it never advances on its own. */
export const PRODUCE_MATCH_NO_POV = {
  title: 'Elige de quién será el vídeo',
  description: 'La demo ya está cargada. Elige uno o varios jugadores para analizar sus jugadas y preparar el vídeo.',
} as const;
export const PRODUCE_PICK_POV_CTA = 'Elegir jugador';

/** Creating a Short failed in transport or on the server; domain errors keep their own text. */
export const PRODUCE_SHORT_CREATE_OFFLINE = offlineMessage();
export const PRODUCE_SHORT_CREATE_ERROR = 'No se pudo crear el vídeo. Vuelve a intentarlo.';
