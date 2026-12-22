import { apiFetch } from '../api/edition-fetch.ts';
import { formatDecimal } from '../format.ts';
import { serverError } from '../human-error.ts';

export const CINEMATIC_CAMERAS = ['pov', 'frontal', 'hombro', 'contraplano'] as const;
export type CinematicCamera = (typeof CINEMATIC_CAMERAS)[number];

export const CINEMATIC_INTENSITIES = ['suave', 'media', 'fuerte'] as const;
export type CinematicIntensity = (typeof CINEMATIC_INTENSITIES)[number];

export type CinematicOptions = {
  round: number | null;
  songId: string | null;
  intensity: CinematicIntensity;
  cards: boolean;
  counter: boolean;
};

type CinematicPlano = { camera: CinematicCamera; frameStart: number; frameEnd: number; change: string };
type CinematicAccent = { frame: number; victims: string[] };
type CinematicCard = { kind: string; frameStart: number; frameEnd: number; title: string; subtitle: string };
type CinematicNotice = { code: string; frame: number };
type CinematicRound = { round: number; bajas: number };
export type CinematicPlan = {
  round: number;
  bpm: number;
  fps: number;
  totalFrames: number;
  planos: CinematicPlano[];
  accents: CinematicAccent[];
  cards: CinematicCard[];
  notices: CinematicNotice[];
};
type CinematicProposal = { rounds: CinematicRound[]; plan: CinematicPlan };
export type CinematicSong = { id: string; title: string };

export const CINEMATIC_CAMERA_LABEL: Readonly<Record<CinematicCamera, string>> = {
  pov: 'POV',
  frontal: 'Frontal',
  hombro: 'Hombro',
  contraplano: 'Contraplano',
};

export const CINEMATIC_ERRORS: Readonly<Record<string, string>> = {
  cinematic_unavailable: 'La Cinemática todavía no está disponible en esta versión.',
  cinematic_not_ready: 'La demo todavía se está analizando.',
  cinematic_one_player: 'Una Cinemática graba a un solo jugador.',
  cinematic_reanalyse: 'Este análisis es antiguo. Vuelve a analizar la demo para preparar una Cinemática.',
  cinematic_no_bajas: 'Este jugador no hace ninguna baja en la partida.',
  cinematic_round: 'Este jugador no hace ninguna baja en esa ronda. Elige otra.',
  cinematic_preview: 'La vista previa cubre como mucho 15 segundos del vídeo.',
  cinematic_not_recorded: 'Para la vista previa hace falta la grabación de esta ronda. Crea antes la Cinemática.',
  generate_work_active: 'Esta demo ya está grabando otro vídeo. Espera a que termine.',
  cinematic_busy: 'Ya hay una Cinemática en marcha para esta demo.',
  cinematic_cameras_unchecked: 'No se ha podido leer la demo para colocar las cámaras, así que no se graba nada.',
  cinematic_song: 'Esa canción ya no está en el catálogo. Elige otra o quita la música.',
};

const NOTICE_TEXT = new Map([
  ['shared_accent', 'Hay bajas demasiado seguidas para dar un golpe a cada una, así que comparten uno.'],
  ['gap_cut', 'Se recorta un hueco sin bajas para no pasar de 60 segundos.'],
  ['default_tempo', 'Sin un tempo claro en la música, los cortes van a 140 BPM.'],
  ['short_entry', 'La primera baja llega muy pronto y no hay tiempo para los planos de entrada.'],
  ['death_after_last', 'El jugador muere poco después de la última baja, así que el final usa una cámara externa.'],
  ['no_map_mesh', 'No se ha podido leer el mapa de tu CS2, así que las cámaras externas van siempre detrás del jugador.'],
  ['cameras_unchecked', 'No se ha podido leer la demo, así que falta comprobar si algo tapa las cámaras externas.'],
  ['kills_after_death', 'No salen las bajas que hace después de morir, porque ya no hay POV que grabar.'],
]);

const COVER_TEXT = new Map([
  ['wall', 'lo tapa una pared'],
  ['smoke', 'lo tapa un humo'],
  ['no_position', 'falta la posición del rival en la demo'],
]);

function cameraChange(planned: unknown, cover: unknown, camera: CinematicCamera): string {
  const from = CINEMATIC_CAMERAS.find((name) => name === planned);
  const reason = COVER_TEXT.get(text(cover));
  if (from === undefined || reason === undefined) return '';
  return from === camera ? `Cambia de lado: ${reason}` : `En lugar de ${CINEMATIC_CAMERA_LABEL[from].toLowerCase()}: ${reason}`;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function whole(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

function span(item: Record<string, unknown>): { frameStart: number; frameEnd: number } | null {
  const frameStart = whole(item.frame_start);
  const frameEnd = whole(item.frame_end);
  return frameStart === null || frameEnd === null || frameEnd <= frameStart ? null : { frameStart, frameEnd };
}

function list<T>(raw: unknown, parse: (item: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  const out: T[] = [];
  for (const item of raw) {
    const parsed = record(item) ? parse(item) : null;
    if (parsed === null) return null;
    out.push(parsed);
  }
  return out;
}

function parsePlan(raw: unknown): CinematicPlan | null {
  if (!record(raw) || !record(raw.options)) return null;
  const round = whole(raw.options.round);
  const totalFrames = whole(raw.total_frames);
  const fps = whole(raw.output_fps);
  const planos = list(raw.planos, (item): CinematicPlano | null => {
    const camera = CINEMATIC_CAMERAS.find((name) => name === item.camera);
    const at = span(item);
    return camera === undefined || at === null ? null : { camera, ...at, change: cameraChange(item.planned, item.cover, camera) };
  });
  const accents = list(raw.accents, (item): CinematicAccent | null => {
    const frame = whole(item.frame);
    return frame === null || !Array.isArray(item.victims) ? null : { frame, victims: item.victims.map(text) };
  });
  const cards = list(raw.cards, (item): CinematicCard | null => {
    const at = span(item);
    return at === null ? null : { kind: text(item.kind), title: text(item.title), subtitle: text(item.subtitle), ...at };
  });
  const notices = list(raw.notices, (item): CinematicNotice | null => {
    const frame = whole(item.frame);
    return frame === null ? null : { code: text(item.code), frame };
  });
  if (round === null || !totalFrames || !fps || typeof raw.bpm !== 'number') return null;
  if (planos === null || accents === null || cards === null || notices === null) return null;
  return { round, bpm: raw.bpm, fps, totalFrames, planos, accents, cards, notices };
}

export function parseCinematicProposal(raw: unknown): CinematicProposal | null {
  if (!record(raw)) return null;
  const rounds = list(raw.rounds, (item): CinematicRound | null => {
    const round = whole(item.round);
    const bajas = whole(item.bajas);
    return round === null || bajas === null ? null : { round, bajas };
  });
  const plan = parsePlan(raw.plan);
  return rounds === null || plan === null ? null : { rounds, plan };
}

export function cinematicPlanUrl(jobId: string, options: CinematicOptions): string {
  const query = new URLSearchParams({ intensity: options.intensity, cards: String(options.cards), counter: String(options.counter) });
  if (options.round !== null) query.set('round', String(options.round));
  if (options.songId !== null) query.set('song_id', options.songId);
  return `/api/demos/${encodeURIComponent(jobId)}/cinematic/plan?${query.toString()}`;
}

export async function fetchCinematicPlan(jobId: string, options: CinematicOptions & { signal?: AbortSignal }): Promise<CinematicProposal> {
  const response = await apiFetch(cinematicPlanUrl(jobId, options), { cache: 'no-store', signal: options.signal });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw serverError(`cinematic plan ${response.status}`, response, record(body) ? body.code : undefined);
  const proposal = parseCinematicProposal(body);
  if (proposal === null) throw new Error('El plan de la Cinemática llegó incompleto.');
  return proposal;
}

export function cinematicNotices(plan: CinematicPlan): string[] {
  const lines = plan.notices.map((notice) => NOTICE_TEXT.get(notice.code)).filter((line) => line !== undefined);
  return [...new Set(lines)];
}

export function frameClock(at: number, fps: number): string {
  const tenths = Math.round((at / fps) * 10);
  const seconds = (tenths % 600) / 10;
  return `${Math.floor(tenths / 600)}:${seconds < 10 ? '0' : ''}${formatDecimal(seconds, 1)}`;
}

export function accentsIn(plan: CinematicPlan, plano: CinematicPlano): CinematicAccent[] {
  return plan.accents.filter((accent) => accent.frame >= plano.frameStart && accent.frame < plano.frameEnd);
}

export function parseCinematicSong(raw: string | null): CinematicSong | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return record(value) && typeof value.id === 'string' && typeof value.title === 'string' ? { id: value.id, title: value.title } : null;
  } catch {
    return null;
  }
}
