import { isCustomHudTheme } from '../custom-hud.ts';
import { isPlayerCardId } from '../player-cards.ts';
import { coerceRadarOpacity, isRadarPosition, isRadarSize } from '../radar-overlay.ts';
import { fullDemoPlanEdit, isFullDemoSnapshot } from '../full-demo-plan.ts';
import {
  DEFAULT_PRE_ROLL_SECONDS,
  isAffiliateStyle,
  isCaptureHud,
  isDemoSource,
  isHookMode,
  isKeyDropStyle,
  isOverlayTheme,
  isPreRollSeconds,
  isVictimReplaySpeed,
  normalizeAffiliateFamily,
  HOOK_MODES,
  type EditConfig,
  type RenderMode,
  type Video,
} from './types.ts';
import type { ReelAction } from './reel-reconcile.ts';

// Mirrors types.BOOKEND_TEXT_MAX_LENGTH; duplicated so Node's TS loader stays type-only.
const BOOKEND_TEXT_MAX_LENGTH = 80;

/** Persisted reel request. Live status comes from the orchestrator, not storage. */
export type ReelIntent = {
  videoId: string; // `${jobId}__${segmentIds.join('_')}`
  jobId: string;
  segmentIds: string[];
  mode: RenderMode;
  /** Render variant / preset name (Kill Feed / Clean POV / Full HUD). */
  variant?: string;
  editConfig: EditConfig;
  songId?: string;
  /** Music gain in (0,1]; absent means full volume (1.0). */
  musicVolume?: number;
  /** Game-audio gain in [0,1] when music is mixed; absent keeps the 0.20 duck. */
  gameVolume?: number;
  title: string;
  map: string;
  score: string;
  /** Display name for the selected SteamID; optional for migrated intents. */
  targetName?: string;
  /** Optional stored cover basename from older Library approvals. */
  selectedCoverName?: string;
  createdAt: number;
  /** A durable start refusal: a reload shows it instead of starting the reel again on its own. */
  admissionFailure?: AdmissionFailure;
};

export type AdmissionFailure = { failureReason: string; retryAction: ReelAction };

const STORE_KEY = 'cliphub.reels.v1';
/** Pre-rebrand key; read once and migrate into STORE_KEY. */
const LEGACY_STORE_KEY = 'fragforge.reels.v1';
/** Keep localStorage bounded; newest intents win. */
const MAX_INTENTS = 50;

/** Default variant and migration target for pre-preset intents. */
export const DEFAULT_VARIANT = 'viral-60-clean';

/** Full Demo reel id suffix. Recap records every stored round, so segmentIds may be empty. */
export const FULL_DEMO_REEL_SUFFIX = 'full-demo' as const;

export const DEFAULT_EDIT_CONFIG: EditConfig = {
  format: 'short-9x16',
  killEffect: 'punch-in',
  transition: 'flash',
  intro: false,
  outro: false,
  hookText: false,
  killCounter: false,
  matchRecap: false,
  voiceComms: false,
  nativeHud: false,
  coverStrategy: 'generated-gameplay',
  introText: '',
  outroText: '',
};

export function loadReelIntents(): ReelIntent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (raw) return coerceIntents(JSON.parse(raw));
    // One-shot migration from the pre-rebrand localStorage key.
    const legacy = window.localStorage.getItem(LEGACY_STORE_KEY);
    if (!legacy) return [];
    const intents = coerceIntents(JSON.parse(legacy));
    if (intents.length > 0) {
      saveReelIntents(intents);
      window.localStorage.removeItem(LEGACY_STORE_KEY);
    }
    return intents;
  } catch {
    return []; // corrupt / unavailable storage: reels are best-effort.
  }
}

export function saveReelIntents(list: ReelIntent[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(-MAX_INTENTS)));
  } catch {
    // quota / privacy mode: in-memory reels still work this session.
  }
}

/** Drop malformed parsed JSON; default soft fields. Pure and unit-tested. */
export function coerceIntents(parsed: unknown): ReelIntent[] {
  if (!Array.isArray(parsed)) return [];
  const out: ReelIntent[] = [];
  for (const v of parsed) {
    if (!v || typeof v !== 'object') continue;
    const r = v as Record<string, unknown>;
    if (typeof r.videoId !== 'string' || typeof r.jobId !== 'string') continue;
    const segmentIds = coerceSegmentIds(r);
    let editConfig: EditConfig;
    try { editConfig = coerceEditConfig(r.editConfig); } catch { continue; }
    if (segmentIds.length === 0 && !isPersistedRecapIntent(r.videoId, editConfig)) continue;
    const intent: ReelIntent = {
      videoId: r.videoId,
      jobId: r.jobId,
      segmentIds,
      mode: r.mode === 'music' ? 'music' : 'clean',
      variant: typeof r.variant === 'string' ? r.variant : DEFAULT_VARIANT,
      editConfig,
      songId: typeof r.songId === 'string' ? r.songId : undefined,
      musicVolume: coerceMusicVolume(r.musicVolume),
      title: typeof r.title === 'string' ? r.title : 'Highlight',
      map: typeof r.map === 'string' ? r.map : 'Unknown',
      score: typeof r.score === 'string' ? r.score : '',
      targetName: typeof r.targetName === 'string' && r.targetName.trim() !== '' ? r.targetName.trim() : undefined,
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
    };
    const gameVolume = coerceUnitVolume(r.gameVolume);
    if (gameVolume !== undefined) intent.gameVolume = gameVolume;
    if (typeof r.selectedCoverName === 'string' && r.selectedCoverName.trim() !== '') {
      intent.selectedCoverName = r.selectedCoverName.trim();
    }
    const admissionFailure = coerceAdmissionFailure(r.admissionFailure);
    if (admissionFailure !== undefined) intent.admissionFailure = admissionFailure;
    out.push(intent);
  }
  return out;
}

function coerceAdmissionFailure(value: unknown): AdmissionFailure | undefined {
  if (!value || typeof value !== 'object' || !('failureReason' in value) || !('retryAction' in value)) return undefined;
  const { failureReason, retryAction } = value;
  if (typeof failureReason !== 'string' || failureReason === '') return undefined;
  if (retryAction !== 'record' && retryAction !== 'render') return undefined;
  return { failureReason, retryAction };
}

/** The intent with its start refusal set, or cleared when `failure` is undefined. */
export function withAdmissionFailure(intent: ReelIntent, failure: AdmissionFailure | undefined): ReelIntent {
  const next: ReelIntent = { ...intent };
  if (failure === undefined) delete next.admissionFailure;
  else next.admissionFailure = failure;
  return next;
}

/** The reel as listed before the orchestrator answers: queued, or failed by a kept start refusal. */
export function videoFromIntent(intent: ReelIntent): Video {
  const failure = intent.admissionFailure;
  return {
    id: intent.videoId,
    jobId: intent.jobId,
    title: intent.title,
    map: intent.map,
    score: intent.score,
    targetName: intent.targetName,
    mode: intent.mode,
    variant: intent.variant,
    songId: intent.songId,
    musicVolume: intent.musicVolume,
    gameVolume: intent.gameVolume,
    editConfig: intent.editConfig,
    status: failure === undefined ? 'queued' : 'failed',
    ...(failure === undefined ? {} : { failureReason: failure.failureReason }),
    createdAt: intent.createdAt,
    availableForSec: 14 * 3600,
  };
}

function isPersistedRecapIntent(videoId: string, edit: EditConfig): boolean {
  return edit.matchRecap || videoId.endsWith(`__${FULL_DEMO_REEL_SUFFIX}`);
}

/** Current segmentIds, or a legacy singular segmentId. Drops non-strings. */
function coerceSegmentIds(r: Record<string, unknown>): string[] {
  if (Array.isArray(r.segmentIds)) {
    return r.segmentIds.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
  }
  if (typeof r.segmentId === 'string' && r.segmentId.length > 0) return [r.segmentId];
  return [];
}

export function coerceEditConfig(value: unknown): EditConfig {
  if (!value || typeof value !== 'object') return DEFAULT_EDIT_CONFIG;
  const raw = value as Partial<EditConfig>;
  if (Object.hasOwn(raw, 'fullDemo')) {
    if (!isFullDemoSnapshot(raw.fullDemo)) throw new Error('Stored Full Demo approval is invalid; review the plan again.');
    return fullDemoPlanEdit(raw.fullDemo);
  }
  const cfg: EditConfig = {
    format: raw.format === 'landscape-16x9' ? 'landscape-16x9' : DEFAULT_EDIT_CONFIG.format,
    killEffect: isKillEffect(raw.killEffect) ? raw.killEffect : DEFAULT_EDIT_CONFIG.killEffect,
    transition: isTransition(raw.transition) ? raw.transition : DEFAULT_EDIT_CONFIG.transition,
    intro: raw.intro === true,
    outro: raw.outro === true,
    hookText: raw.hookText === true,
    killCounter: raw.killCounter === true,
    matchRecap: raw.matchRecap === true,
    voiceComms: raw.voiceComms === true,
    nativeHud: raw.nativeHud === true,
    coverStrategy: raw.coverStrategy === 'no-cover' ? 'no-cover' : DEFAULT_EDIT_CONFIG.coverStrategy,
    introText: coerceBookendText(raw.introText),
    outroText: coerceBookendText(raw.outroText),
  };
  if (raw.deathReel === true) cfg.deathReel = true;
  if (raw.separateShorts === true) cfg.separateShorts = true;
  if (!cfg.deathReel && !cfg.matchRecap) {
    if (Array.isArray(raw.hookVariants)) {
      const variants = HOOK_MODES.filter((mode) => raw.hookVariants?.includes(mode));
      if (variants.length >= 2 && !cfg.separateShorts) cfg.hookVariants = variants;
      else if (variants.length === 1) cfg.hook = variants[0];
    }
    if (!cfg.hookVariants && isHookMode(raw.hook)) {
      cfg.hook = raw.hook;
      if (raw.hook === 'text') cfg.hookText = true;
    }
  }
  if (raw.centeredKillfeed === true) cfg.centeredKillfeed = true;
  if (raw.verticalHud === true) cfg.verticalHud = true;
  if (cfg.verticalHud && isCustomHudTheme(raw.verticalHudTheme)) cfg.verticalHudTheme = raw.verticalHudTheme;
  if (raw.radar === true) {
    cfg.radar = true;
    if (isRadarPosition(raw.radarPosition)) cfg.radarPosition = raw.radarPosition;
    if (isRadarSize(raw.radarSize)) cfg.radarSize = raw.radarSize;
    const radarOpacity = coerceRadarOpacity(raw.radarOpacity);
    if (radarOpacity !== undefined) cfg.radarOpacity = radarOpacity;
  }
  const voiceVolume = coerceUnitVolume(raw.voiceVolume);
  if (voiceVolume !== undefined) cfg.voiceVolume = voiceVolume;
  if (raw.capture120Fps === true) cfg.capture120Fps = true;
  if (raw.impactSound === true) cfg.impactSound = true;
  if (raw.victimReplay === true) cfg.victimReplay = true;
  if (cfg.victimReplay && isVictimReplaySpeed(raw.victimReplaySpeed)) cfg.victimReplaySpeed = raw.victimReplaySpeed;
  if (isPreRollSeconds(raw.preRollSeconds) && raw.preRollSeconds !== DEFAULT_PRE_ROLL_SECONDS) cfg.preRollSeconds = raw.preRollSeconds;
  if (isCaptureHud(raw.captureHud)) cfg.captureHud = raw.captureHud;
  if (raw.portraitSafeKillfeed === true) cfg.portraitSafeKillfeed = true;
  if (raw.playBadges === true) cfg.playBadges = true;
  if (raw.winProbability === true) cfg.winProbability = true;
  if (raw.playerLabels === true) cfg.playerLabels = true;
  if (raw.grenadeTrails === true) cfg.grenadeTrails = true;
  if (raw.statsCard === true) cfg.statsCard = true;
  if (isPlayerCardId(raw.openingCard)) cfg.openingCard = raw.openingCard;
  if (isPlayerCardId(raw.endCard)) cfg.endCard = raw.endCard;
  if (isPlayerCardId(raw.coverCard)) cfg.coverCard = raw.coverCard;
  if (raw.brandWatermark === true) cfg.brandWatermark = true;
  if (raw.brandBanner === true) cfg.brandBanner = true;
  if (raw.subscribeBanner === true) cfg.subscribeBanner = true;
  if (raw.overlayLanguage === 'en') cfg.overlayLanguage = 'en';
  if (raw.subtitles === true) {
    cfg.subtitles = true;
    const hidden = Array.isArray(raw.subtitlesHidden) ? raw.subtitlesHidden.filter((id) => typeof id === 'string') : [];
    if (hidden.length > 0) cfg.subtitlesHidden = hidden;
  }
  const family =
    typeof raw.keyDropFamily === 'string' ? normalizeAffiliateFamily(raw.keyDropFamily) : '';
  if (typeof raw.keyDropStyle === 'string') {
    if (family && isAffiliateStyle(family, raw.keyDropStyle) && isKeyDropStyle(raw.keyDropStyle)) {
      cfg.keyDropFamily = family;
      cfg.keyDropStyle = raw.keyDropStyle;
    } else if (!family && isKeyDropStyle(raw.keyDropStyle)) {
      cfg.keyDropFamily = 'KEYDROP';
      cfg.keyDropStyle = raw.keyDropStyle;
    }
  }
  if (typeof raw.keyDropCode === 'string' && raw.keyDropCode.trim() !== '') {
    cfg.keyDropCode = raw.keyDropCode.trim().toUpperCase().slice(0, 16);
  }
  if (
    typeof raw.keyDropPositionY === 'number' &&
    raw.keyDropPositionY >= 0.025 &&
    raw.keyDropPositionY <= 0.975
  ) {
    cfg.keyDropPositionY = raw.keyDropPositionY;
  }
  if (typeof raw.keyDropStartSeconds === 'number' && raw.keyDropStartSeconds >= 0) {
    cfg.keyDropStartSeconds = raw.keyDropStartSeconds;
  }
  if (typeof raw.keyDropEndSeconds === 'number' && raw.keyDropEndSeconds > 0) {
    cfg.keyDropEndSeconds = raw.keyDropEndSeconds;
  }
  if (isDemoSource(raw.demoSource)) {
    cfg.demoSource = raw.demoSource;
  }
  if (isOverlayTheme(raw.overlayTheme)) {
    cfg.overlayTheme = raw.overlayTheme;
  }
  return cfg;
}

/** Accept only a real number in (0,1]; anything else becomes undefined. */
function coerceMusicVolume(value: unknown): number | undefined {
  return typeof value === 'number' && value > 0 && value <= 1 ? value : undefined;
}

function coerceUnitVolume(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

function coerceBookendText(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, BOOKEND_TEXT_MAX_LENGTH) : '';
}

function isKillEffect(value: unknown): value is EditConfig['killEffect'] {
  return (
    value === 'clean' ||
    value === 'punch-in' ||
    value === 'velocity' ||
    value === 'freeze-flash' ||
    value === 'shake' ||
    value === 'glitch'
  );
}

function isTransition(value: unknown): value is EditConfig['transition'] {
  return (
    value === 'cut' ||
    value === 'flash' ||
    value === 'whip' ||
    value === 'dip' ||
    value === 'glitch' ||
    value === 'zoom-whip'
  );
}
