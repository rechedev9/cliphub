import { prettifyWeapon } from '../api/map.ts';
import { FULL_DEMO_CAMERA_DEFAULT, FULL_DEMO_CAMERA_MAX, type FullDemoCameraCandidate, type FullDemoDocument, type FullDemoOptions } from '../full-demo-plan.ts';
import { fullDemoWarningText } from './full-demo-notices.ts';

export type CameraChoice = FullDemoCameraCandidate & {
  enemy: string;
  time: string;
  details: string[];
  effectiveRank: number;
  recommended: boolean;
};

const HIGHLIGHT_LABELS: Readonly<Record<string, string>> = {
  entry: 'Entry',
  wallbang: 'Wallbang',
  through_smoke: 'A través de humo',
  noscope: 'No-scope',
  attacker_blind: 'Cegado',
  flick: 'Flick',
  retake: 'Retake',
  post_plant: 'Post-plant',
  eco_win: 'Eco ganada',
};

function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function highlightLabel(code: string): string | null {
  if (code.startsWith('clutch_won:')) return `Clutch ${code.slice('clutch_won:'.length)} ganado`;
  if (code.startsWith('clutch_lost:')) return `Clutch ${code.slice('clutch_lost:'.length)} perdido`;
  if (code.startsWith('clutch:')) return `Clutch ${code.slice('clutch:'.length)}`;
  return HIGHLIGHT_LABELS[code] ?? null;
}

function roundKillsLabel(kills: number | undefined): string | null {
  if (!kills || kills < 2) return null;
  if (kills >= 5) return 'ACE en la ronda';
  return `${kills}K en la ronda`;
}

export function cameraCandidateDetails(candidate: Pick<FullDemoCameraCandidate, 'weapon' | 'headshot' | 'round_kills' | 'highlights'>): string[] {
  const parts: string[] = [];
  if (candidate.weapon) parts.push(prettifyWeapon(candidate.weapon));
  if (candidate.headshot) parts.push('HS');
  const multi = roundKillsLabel(candidate.round_kills);
  if (multi) parts.push(multi);
  for (const code of candidate.highlights ?? []) {
    const label = highlightLabel(code);
    if (label) parts.push(label);
  }
  return parts;
}

export function visibleCameraCandidates(candidates: readonly FullDemoCameraCandidate[], rounds: readonly number[] | undefined): CameraChoice[] {
  const filter = rounds && rounds.length > 0 ? new Set(rounds) : null;
  const scoped = filter ? candidates.filter((entry) => filter.has(entry.round)) : [...candidates];
  const ranked = [...scoped].sort((a, b) => (b.score - a.score) || (a.round - b.round));
  const rankById = new Map<string, number>();
  ranked.forEach((entry, index) => rankById.set(entry.id, index + 1));
  return scoped
    .sort((a, b) => a.kill_tick - b.kill_tick)
    .map((entry) => {
      const effectiveRank = rankById.get(entry.id) ?? entry.rank;
      return {
        ...entry,
        enemy: entry.enemy_name.trim() || 'Rival',
        time: clock(entry.round_seconds),
        details: cameraCandidateDetails(entry),
        effectiveRank,
        recommended: effectiveRank > 0 && effectiveRank <= FULL_DEMO_CAMERA_DEFAULT,
      };
    });
}

export function autoCameraIds(choices: readonly CameraChoice[], max = FULL_DEMO_CAMERA_DEFAULT): string[] {
  const cap = Math.min(FULL_DEMO_CAMERA_MAX, Math.max(1, max));
  return [...choices]
    .sort((a, b) => a.effectiveRank - b.effectiveRank)
    .slice(0, cap)
    .map((choice) => choice.id)
    .sort();
}

export function effectiveCameraSelection(choices: readonly CameraChoice[], camera: FullDemoOptions['second_camera']): Set<string> {
  if (!camera?.enabled) return new Set();
  const valid = new Set(choices.map((choice) => choice.id));
  if (camera.selected && camera.selected.length > 0) {
    return new Set(camera.selected.filter((id) => valid.has(id)).slice(0, FULL_DEMO_CAMERA_MAX));
  }
  const removed = new Set(camera.removed ?? []);
  const cap = camera.max_windows || FULL_DEMO_CAMERA_DEFAULT;
  return new Set(autoCameraIds(choices, cap).filter((id) => !removed.has(id)));
}

export function isAutoCameraSelection({ choices, selected, max = FULL_DEMO_CAMERA_DEFAULT }: { choices: readonly CameraChoice[]; selected: ReadonlySet<string>; max?: number }): boolean {
  const target = autoCameraIds(choices, max);
  return target.length === selected.size && target.every((id) => selected.has(id));
}

export function cameraIdRound(id: string): number | null {
  const found = /^round-(\d+)-camera-\d+$/.exec(id)?.[1];
  return found === undefined ? null : Number(found);
}

export function cameraOmittedText(id: string): string {
  const round = cameraIdRound(id);
  return `${round === null ? 'La segunda cámara' : `La segunda cámara de la ronda ${round}`} no se pudo grabar y el vídeo sale sin ella.`;
}

export function cameraEmptyReason(document: FullDemoDocument | null): string {
  const notice = (document?.warnings ?? []).find((entry) => entry.code.startsWith('second_camera_'));
  return (notice ? fullDemoWarningText(notice) : '') || 'Ninguna baja de estas rondas cumple la condición: el rival tiene que aguantar el ángulo 5 s antes de la baja.';
}
