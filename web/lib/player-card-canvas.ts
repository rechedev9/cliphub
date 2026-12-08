import type { OverlayLanguage } from './overlay-language.ts';
import {
  PLAYER_CARD_SIZES,
  type LibraryCardBrand,
  type LibraryCardMetrics,
  type PlayerCardSize,
} from './player-cards.ts';

export type CardStatItem = { label: string; value: string };

export type PlayerCardRenderModel = {
  width: number;
  height: number;
  initials: string;
  name: string;
  team: string;
  role: string;
  map: string;
  resultLabel: string;
  outcome: 'won' | 'lost' | 'tied' | 'none';
  ratingText: string;
  ratingLabel: string;
  faceitLevel: string;
  faceitElo: string;
  stats: CardStatItem[];
  bestStat: CardStatItem | null;
  bestRoundLabel: string;
  bestRoundText: string;
  brandChannel: string;
  studioMark: string;
  template: string;
};

const ROLES_ES: Record<string, string> = {
  awp: 'AWPER',
  entry: 'ENTRY',
  support: 'SOPORTE',
  rifler: 'RIFLER',
};

const ROLES_EN: Record<string, string> = {
  awp: 'AWPER',
  entry: 'ENTRY',
  support: 'SUPPORT',
  rifler: 'RIFLER',
};

export function cardInitials(name: string): string {
  const words = name.trim().split(/[^a-zA-Z0-9\p{L}]+/u).filter((w) => w.length > 0);
  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase();
  }
  if (words.length === 1) {
    return (words[0] ?? '').slice(0, 2).toUpperCase();
  }
  return '?';
}

export function cardSizeDimensions(size: PlayerCardSize): { width: number; height: number } {
  const found = PLAYER_CARD_SIZES.find((entry) => entry.id === size);
  return found ? { width: found.width, height: found.height } : { width: 1080, height: 1350 };
}

function perRound(total: number, rounds: number): number {
  return rounds > 0 ? total / rounds : 0;
}

export function buildCardRenderModel({
  card,
  template = 'resumen',
  size = 'social-4x5',
  language = 'es',
  brand,
  studioMark = 'ClipHub',
}: {
  card: LibraryCardMetrics;
  template?: string;
  size?: PlayerCardSize;
  language?: OverlayLanguage;
  brand?: LibraryCardBrand | undefined;
  studioMark?: string;
}): PlayerCardRenderModel {
  const { width, height } = cardSizeDimensions(size);
  const en = language === 'en';
  const roles = en ? ROLES_EN : ROLES_ES;
  const rounds = card.rounds ?? 0;
  const kd = card.kills / Math.max(card.deaths, 1);

  const allStats: { key: string; label: string; value: string; lead: number }[] = [];
  if (card.rating !== undefined) {
    allStats.push({ key: 'rating', label: en ? 'CLIPHUB RATING' : 'RATING CLIPHUB', value: card.rating.toFixed(2), lead: card.rating });
  }
  allStats.push({ key: 'kd', label: 'K/D', value: kd.toFixed(2), lead: kd });
  if (card.adr !== undefined) {
    allStats.push({ key: 'adr', label: 'ADR', value: card.adr.toFixed(1), lead: card.adr / 80 });
  }
  if (card.kast !== undefined) {
    allStats.push({ key: 'kast', label: 'KAST', value: `${Math.round(card.kast)}%`, lead: card.kast / 70 });
  }
  if (card.hs_pct !== undefined) {
    allStats.push({ key: 'hs', label: 'HS', value: `${Math.round(card.hs_pct)}%`, lead: card.hs_pct / 50 });
  }
  if (card.opening_kills !== undefined) {
    allStats.push({
      key: 'entries',
      label: en ? 'ENTRIES' : 'ENTRADAS',
      value: String(card.opening_kills),
      lead: perRound(card.opening_kills, rounds) / 0.1,
    });
  }
  if (card.utility_damage !== undefined) {
    allStats.push({
      key: 'utility',
      label: en ? 'UTILITY' : 'UTILIDAD',
      value: String(card.utility_damage),
      lead: perRound(card.utility_damage, rounds) / 6,
    });
  }

  let stats: CardStatItem[] = [];
  let bestStat: CardStatItem | null = null;
  if (template === 'ficha') {
    stats = allStats.filter((s) => s.key !== 'entries' && s.key !== 'utility').slice(0, 3).map(({ label, value }) => ({ label, value }));
  } else if (template === 'mvp') {
    let bestLead = -1;
    for (const s of allStats) {
      if (s.lead > bestLead) {
        bestLead = s.lead;
        bestStat = { label: s.label, value: s.value };
      }
    }
  } else {
    stats = allStats.filter((s) => s.key !== 'rating').map(({ label, value }) => ({ label, value }));
  }

  let resultLabel = '';
  let outcome: PlayerCardRenderModel['outcome'] = 'none';
  if (card.result) {
    if (card.result.own > card.result.rival) {
      outcome = 'won';
      resultLabel = en ? `WIN ${card.result.own}-${card.result.rival}` : `VICTORIA ${card.result.own}-${card.result.rival}`;
    } else if (card.result.own < card.result.rival) {
      outcome = 'lost';
      resultLabel = en ? `LOSS ${card.result.own}-${card.result.rival}` : `DERROTA ${card.result.own}-${card.result.rival}`;
    } else {
      outcome = 'tied';
      resultLabel = en ? `DRAW ${card.result.own}-${card.result.rival}` : `EMPATE ${card.result.own}-${card.result.rival}`;
    }
  }

  const bestRoundText =
    card.best_round && card.best_round.round > 0
      ? `R${card.best_round.round} (+${Math.round(card.best_round.delta * 100)}%)`
      : '';

  return {
    width,
    height,
    initials: cardInitials(card.name),
    name: card.name.trim() || 'Jugador',
    team: (card.team ?? '').trim(),
    role: roles[card.role ?? ''] ?? '',
    map: (card.map ?? '').trim().replace(/^de_/, '').toUpperCase(),
    resultLabel,
    outcome,
    ratingText: card.rating !== undefined ? card.rating.toFixed(2) : '',
    ratingLabel: en ? 'CLIPHUB RATING' : 'RATING CLIPHUB',
    faceitLevel: card.faceit?.level && card.faceit.level > 0 ? `${en ? 'LEVEL' : 'NIVEL'} ${card.faceit.level}` : '',
    faceitElo: card.faceit?.elo && card.faceit.elo > 0 ? `${card.faceit.elo} ELO` : '',
    stats,
    bestStat,
    bestRoundLabel: en ? 'BEST ROUND' : 'MEJOR RONDA',
    bestRoundText,
    brandChannel: (brand?.channel_name ?? '').trim(),
    studioMark: studioMark.trim() || 'ClipHub',
    template,
  };
}

function loadImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawAvatar({
  ctx,
  cx,
  cy,
  radius,
  photo,
  initials,
  fontSize,
}: {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  radius: number;
  photo: HTMLImageElement | null;
  initials: string;
  fontSize: number;
}): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = '#26304A';
  ctx.fill();
  ctx.clip();
  if (photo && photo.width > 0 && photo.height > 0) {
    const scale = Math.max((radius * 2) / photo.width, (radius * 2) / photo.height);
    const drawW = photo.width * scale;
    const drawH = photo.height * scale;
    ctx.drawImage(photo, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  } else {
    ctx.fillStyle = '#FFC83D';
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy + 2);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#FFC83D';
  ctx.stroke();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, weight: number): void {
  let size = startSize;
  while (size > 24) {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
}

const OUTCOME_STYLE: Record<PlayerCardRenderModel['outcome'], { bg: string; fg: string }> = {
  won: { bg: 'rgba(22,163,74,0.22)', fg: '#86EFAC' },
  lost: { bg: 'rgba(220,38,38,0.22)', fg: '#FCA5A5' },
  tied: { bg: 'rgba(255,255,255,0.1)', fg: '#F5F7FB' },
  none: { bg: 'rgba(255,255,255,0.1)', fg: '#F5F7FB' },
};

function cardContainerHeight(size: PlayerCardSize): number {
  if (size === 'square') return 960;
  if (size === 'social-4x5') return 1150;
  return 1240;
}

export async function renderPlayerCardToCanvas({
  canvas,
  card,
  template = 'resumen',
  size = 'social-4x5',
  language = 'es',
  imageData,
  brand,
  studioMark = 'ClipHub',
}: {
  canvas: HTMLCanvasElement;
  card: LibraryCardMetrics;
  template?: string;
  size?: PlayerCardSize;
  language?: OverlayLanguage;
  imageData?: string | undefined;
  brand?: LibraryCardBrand | undefined;
  studioMark?: string;
}): Promise<void> {
  const model = buildCardRenderModel({ card, template, size, language, brand, studioMark });
  canvas.width = model.width;
  canvas.height = model.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible.');

  const [photo, brandLogo] = await Promise.all([loadImage(imageData), loadImage(brand?.logo_data)]);

  const bg = ctx.createRadialGradient(model.width * 0.2, model.height * 0.15, 40, model.width * 0.5, model.height * 0.5, model.height * 0.85);
  bg.addColorStop(0, '#1E2A4A');
  bg.addColorStop(1, '#090D18');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, model.width, model.height);

  const isSquare = size === 'square';
  const cardX = 60;
  const cardW = model.width - 120;
  const cardH = cardContainerHeight(size);
  const cardY = Math.round((model.height - cardH) / 2);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 70;
  ctx.shadowOffsetY = 28;
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 40);
  const cardBg = ctx.createLinearGradient(cardX, cardY, cardX + cardW * 0.4, cardY + cardH);
  cardBg.addColorStop(0, '#18213A');
  cardBg.addColorStop(0.72, '#0C111E');
  cardBg.addColorStop(1, '#0C111E');
  ctx.fillStyle = cardBg;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.clip();
  const bar = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
  bar.addColorStop(0, '#FFC83D');
  bar.addColorStop(1, '#FF8A3D');
  ctx.fillStyle = bar;
  ctx.fillRect(cardX, cardY, cardW, 10);
  ctx.restore();

  ctx.save();
  roundRectPath(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();
  ctx.restore();

  const padX = isSquare ? 48 : 56;
  const innerX = cardX + padX;
  const innerW = cardW - padX * 2;
  let cursorY = cardY + (isSquare ? 48 : 56);

  if (model.resultLabel || model.map) {
    let pillX = innerX;
    if (model.resultLabel) {
      const style = OUTCOME_STYLE[model.outcome];
      ctx.font = '700 26px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
      const labelW = ctx.measureText(model.resultLabel).width + 40;
      roundRectPath(ctx, pillX, cursorY, labelW, 48, 12);
      ctx.fillStyle = style.bg;
      ctx.fill();
      ctx.fillStyle = style.fg;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(model.resultLabel, pillX + 20, cursorY + 25);
      pillX += labelW + 18;
    }
    if (model.map) {
      ctx.font = '700 26px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
      ctx.fillStyle = '#A9BACD';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(model.map, pillX, cursorY + 25);
    }
    cursorY += 72;
  }

  const avatarR = isSquare ? 68 : 84;
  drawAvatar({
    ctx,
    cx: innerX + avatarR,
    cy: cursorY + avatarR,
    radius: avatarR,
    photo,
    initials: model.initials,
    fontSize: isSquare ? 54 : 66,
  });

  const ratingBoxW = model.ratingText && model.template !== 'mvp' ? 210 : 0;
  const nameX = innerX + avatarR * 2 + 28;
  const nameMaxW = innerW - avatarR * 2 - 28 - (ratingBoxW > 0 ? ratingBoxW + 20 : 0);

  fitText(ctx, model.name, nameMaxW, isSquare ? 50 : 58, 800);
  ctx.fillStyle = '#F5F7FB';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(model.name, nameX, cursorY + 8, nameMaxW);

  let badgeY = cursorY + (isSquare ? 72 : 82);
  if (model.team) {
    ctx.font = '600 26px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillStyle = '#A9BACD';
    ctx.fillText(model.team.toUpperCase(), nameX, badgeY, nameMaxW);
    badgeY += 38;
  }

  let chipX = nameX;
  if (model.role) {
    ctx.font = '700 22px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    const w = ctx.measureText(model.role).width + 32;
    roundRectPath(ctx, chipX, badgeY, w, 38, 19);
    ctx.fillStyle = '#FFC83D';
    ctx.fill();
    ctx.fillStyle = '#10131C';
    ctx.textBaseline = 'middle';
    ctx.fillText(model.role, chipX + 16, badgeY + 20);
    chipX += w + 10;
  }
  for (const tag of [model.faceitLevel, model.faceitElo]) {
    if (!tag) continue;
    ctx.font = '700 20px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    const w = ctx.measureText(tag).width + 28;
    if (chipX + w > nameX + nameMaxW) break;
    roundRectPath(ctx, chipX, badgeY, w, 38, 10);
    ctx.fillStyle = 'rgba(255,85,0,0.14)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FF5500';
    ctx.stroke();
    ctx.fillStyle = '#FFB08A';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, chipX + 14, badgeY + 20);
    chipX += w + 10;
  }

  if (ratingBoxW > 0) {
    const rx = cardX + cardW - padX - ratingBoxW;
    const rh = avatarR * 2;
    roundRectPath(ctx, rx, cursorY, ratingBoxW, rh, 22);
    ctx.fillStyle = 'rgba(255,200,61,0.08)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,200,61,0.28)';
    ctx.stroke();
    ctx.fillStyle = '#FFC83D';
    ctx.font = `800 ${isSquare ? 72 : 84}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(model.ratingText, rx + ratingBoxW / 2, cursorY + rh * 0.44);
    ctx.fillStyle = '#A9BACD';
    ctx.font = '600 17px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillText(model.ratingLabel, rx + ratingBoxW / 2, cursorY + rh * 0.8);
  }

  cursorY += avatarR * 2 + (isSquare ? 30 : 42);

  if (model.template === 'mvp' && model.bestStat) {
    const mvpH = isSquare ? 260 : 320;
    roundRectPath(ctx, innerX, cursorY, innerW, mvpH, 28);
    ctx.fillStyle = 'rgba(255,200,61,0.08)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,200,61,0.34)';
    ctx.stroke();
    ctx.fillStyle = '#FFC83D';
    ctx.font = `800 ${isSquare ? 110 : 132}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(model.bestStat.value, innerX + innerW / 2, cursorY + mvpH * 0.42);
    ctx.fillStyle = '#A9BACD';
    ctx.font = '600 30px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillText(model.bestStat.label, innerX + innerW / 2, cursorY + mvpH * 0.78);
    cursorY += mvpH + 28;
  } else if (model.stats.length > 0) {
    const cols = model.stats.length <= 3 ? model.stats.length : 3;
    const gap = 16;
    const tileW = (innerW - gap * (cols - 1)) / cols;
    const tileH = isSquare ? 132 : 156;
    model.stats.forEach((item, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const tx = innerX + col * (tileW + gap);
      const ty = cursorY + row * (tileH + gap);
      roundRectPath(ctx, tx, ty, tileW, tileH, 20);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#A9BACD';
      ctx.font = '600 20px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
      ctx.fillText(item.label, tx + 22, ty + 22);
      ctx.fillStyle = '#F5F7FB';
      ctx.font = `800 ${isSquare ? 46 : 52}px system-ui, -apple-system, Segoe UI, Arial, sans-serif`;
      ctx.fillText(item.value, tx + 22, ty + 58);
    });
    const rows = Math.ceil(model.stats.length / cols);
    cursorY += rows * tileH + (rows - 1) * gap + (isSquare ? 20 : 28);
  }

  if (model.bestRoundText) {
    const hlH = isSquare ? 82 : 92;
    roundRectPath(ctx, innerX, cursorY, innerW, hlH, 20);
    ctx.fillStyle = 'rgba(255,200,61,0.08)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,200,61,0.28)';
    ctx.stroke();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFC83D';
    ctx.font = '700 22px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillText(model.bestRoundLabel, innerX + 24, cursorY + hlH / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#F5F7FB';
    ctx.font = '800 36px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillText(model.bestRoundText, innerX + innerW - 24, cursorY + hlH / 2);
  }

  const footerY = cardY + cardH - (isSquare ? 68 : 78);
  ctx.beginPath();
  ctx.moveTo(innerX, footerY - 22);
  ctx.lineTo(innerX + innerW, footerY - 22);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.stroke();

  let brandX = innerX;
  if (brandLogo && brandLogo.width > 0 && brandLogo.height > 0) {
    ctx.save();
    roundRectPath(ctx, brandX, footerY - 6, 44, 44, 10);
    ctx.clip();
    ctx.drawImage(brandLogo, brandX, footerY - 6, 44, 44);
    ctx.restore();
    brandX += 58;
  }
  if (model.brandChannel) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F5F7FB';
    ctx.font = '700 26px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
    ctx.fillText(model.brandChannel, brandX, footerY + 16);
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(169,186,205,0.65)';
  ctx.font = '600 22px system-ui, -apple-system, Segoe UI, Arial, sans-serif';
  ctx.fillText(model.studioMark, innerX + innerW, footerY + 16);
}

export async function exportPlayerCardCanvasPng({
  card,
  template = 'resumen',
  size = 'social-4x5',
  language = 'es',
  imageData,
  brand,
  studioMark = 'ClipHub',
}: {
  card: LibraryCardMetrics;
  template?: string;
  size?: PlayerCardSize;
  language?: OverlayLanguage;
  imageData?: string | undefined;
  brand?: LibraryCardBrand | undefined;
  studioMark?: string;
}): Promise<Blob> {
  const canvas = document.createElement('canvas');
  await renderPlayerCardToCanvas({ canvas, card, template, size, language, imageData, brand, studioMark });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('No se pudo exportar la imagen PNG.'));
    }, 'image/png');
  });
}
