import { affiliateFamilyLabel, DEFAULT_PRE_ROLL_SECONDS, type EditConfig } from '../api/types.ts';
import { MULTI_PLAYER_CARD_REASON } from '../player-cards.ts';
import { missingAffiliateCode } from '../reel-brief.ts';

export const KILL_EFFECT_CHOICES: ReadonlyArray<{ value: EditConfig['killEffect']; label: string; title?: string }> = [
  { value: 'punch-in', label: 'Impacto', title: 'Un zoom rápido hacia la mira en cada baja.' },
  { value: 'clean', label: 'Limpio', title: 'Sin efecto en las bajas.' },
  { value: 'velocity', label: 'Velocidad' },
  { value: 'freeze-flash', label: 'Congelado' },
  { value: 'shake', label: 'Terremoto' },
  { value: 'glitch', label: 'Glitch' },
];

export const TRANSITION_CHOICES: ReadonlyArray<{ value: EditConfig['transition']; label: string }> = [
  { value: 'flash', label: 'Destello' },
  { value: 'cut', label: 'Corte' },
  { value: 'whip', label: 'Barrido' },
  { value: 'dip', label: 'Fundido' },
  { value: 'glitch', label: 'Glitch' },
  { value: 'zoom-whip', label: 'Zoom-whip' },
];

export type ShortOptionId =
  | 'kind'
  | 'saved-style'
  | 'plays'
  | 'source'
  | 'delivery'
  | 'style'
  | 'pre-roll'
  | 'music'
  | 'effects'
  | 'texts'
  | 'overlays'
  | 'cards'
  | 'cover'
  | 'brand'
  | 'affiliate'
  | 'subtitles';

export type ShortOptionContext = {
  multiPov: boolean;
  deathReel: boolean;
  hasKills: boolean;
  hasDeaths: boolean;
};

export type ShortOptionBlocks = Partial<Record<ShortOptionId, string>>;

export function shortOptionBlocks({ multiPov, deathReel, hasKills, hasDeaths }: ShortOptionContext): ShortOptionBlocks {
  const blocks: ShortOptionBlocks = {};
  if (multiPov) {
    blocks.source = 'Con varios jugadores, el Short lleva solo sus kills.';
    blocks['pre-roll'] = `Con varios jugadores, cada jugada empieza siempre ${DEFAULT_PRE_ROLL_SECONDS} s antes.`;
    blocks.cards = MULTI_PLAYER_CARD_REASON;
  } else if (!hasDeaths) {
    blocks.source = 'No hay clips de muertes de este jugador en la partida.';
  } else if (!hasKills) {
    blocks.source = 'Este jugador no tiene kills en la partida: el Short lleva sus muertes.';
  }
  if (deathReel) {
    blocks.delivery = 'Un lote solo lleva kills, y este Short lleva muertes.';
    blocks['pre-roll'] = 'Solo cambia las kills, y este Short lleva muertes.';
  }
  return blocks;
}

function joined(parts: readonly (string | false)[], empty: string): string {
  const active = parts.filter((part) => part !== false);
  return active.length > 0 ? active.join(' · ') : empty;
}

function labelOf<T extends string>(choices: ReadonlyArray<{ value: T; label: string }>, value: T): string {
  return choices.find((choice) => choice.value === value)?.label ?? value;
}

function isKillShort(edit: EditConfig): boolean {
  return edit.format === 'short-9x16' && !edit.deathReel;
}

export function effectsSummary(edit: EditConfig): string {
  return joined(
    [
      labelOf(KILL_EFFECT_CHOICES, edit.killEffect),
      labelOf(TRANSITION_CHOICES, edit.transition),
      edit.capture120Fps === true && '120 FPS',
      edit.impactSound === true && isKillShort(edit) && 'Sonido de impacto',
    ],
    '',
  );
}

function hookSummary(edit: EditConfig): string | false {
  const variants = edit.hookVariants?.length ?? 0;
  if (variants >= 2) return `Gancho A/B (${variants})`;
  if (edit.hook === 'best_kill') return 'Gancho mejor kill';
  return (edit.hook === 'text' || edit.hookText) && 'Título';
}

export function textsSummary(edit: EditConfig): string {
  return joined(
    [
      hookSummary(edit),
      edit.killCounter && 'Contador de kills',
      edit.playBadges === true && 'Insignias',
      edit.winProbability === true && 'Prob. de victoria',
      (edit.intro || edit.outro) && 'Apertura / cierre',
      edit.overlayLanguage === 'en' && 'Textos en inglés',
    ],
    'Sin textos',
  );
}

export function overlaysSummary(edit: EditConfig): string {
  const verticalHud = edit.verticalHud === true && isKillShort(edit);
  return joined(
    [
      edit.victimReplay === true && !edit.deathReel && 'Repetición',
      edit.playerLabels === true && 'Nombres y vida',
      edit.grenadeTrails === true && 'Estelas de granadas',
      edit.radar === true && 'Radar',
      verticalHud && 'HUD vertical',
      (verticalHud || (edit.centeredKillfeed === true && isKillShort(edit))) && 'Kill feed centrada',
    ],
    'Nada',
  );
}

export function cardsSummary(edit: EditConfig): string {
  return joined(
    [
      Boolean(edit.openingCard) && 'Carta de apertura',
      Boolean(edit.endCard) && 'Carta final',
      Boolean(edit.coverCard) && edit.coverStrategy !== 'no-cover' && 'Carta en la portada',
      edit.statsCard === true && !edit.endCard && 'Estadísticas',
    ],
    'Sin cartas',
  );
}

export function coverSummary(edit: EditConfig): string {
  return edit.coverStrategy === 'no-cover' ? 'Sin portada' : 'Fotograma del vídeo';
}

export function brandSummary(edit: EditConfig): string {
  return joined(
    [
      edit.brandWatermark === true && 'Marca de agua',
      edit.brandBanner === true && !edit.keyDropStyle && 'Sponsor',
      edit.subscribeBanner === true && 'Like y suscripción',
    ],
    'Sin marca',
  );
}

export function affiliateSummary(edit: EditConfig): string {
  if (!edit.keyDropStyle) return 'Sin banner';
  if (missingAffiliateCode(edit)) return 'Falta tu código';
  return `${affiliateFamilyLabel(edit.keyDropFamily ?? '', edit.keyDropStyle)} · ${edit.keyDropCode?.trim().toUpperCase()}`;
}
