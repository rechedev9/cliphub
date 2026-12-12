import { NAV_SECTIONS } from '../nav.ts';
import { DRAFTS_HREF } from '../clips/routes.ts';
import type { DraftCard } from '../studio-query/draft-cards.ts';
import type { FaceitFollowedPlayer } from '../api/faceit.ts';
import type { StreamJob } from '../api/streams.ts';
import type { Match, Video } from '../api/types.ts';
import {
  FACEIT_PLAYERS_HREF,
  LONG_VIDEOS_HREF,
  RESULTS_HREF,
  SHORTS_HREF,
  STORAGE_HREF,
  STREAMS_HREF,
  demoVisorEntryId,
  flowHref,
  produceHref,
  streamEditorHref,
  visorHref,
} from '../clips/routes.ts';
import { prettyMapName } from '../format.ts';
import { foldSearch } from './results.ts';

export type DesktopPaletteGroup = 'draft' | 'action' | 'section' | 'video' | 'demo' | 'stream' | 'faceit';

export const DESKTOP_PALETTE_GROUP_LABEL: Record<DesktopPaletteGroup, string> = {
  draft: 'Borradores',
  action: 'Acciones rápidas',
  section: 'Secciones',
  video: 'Vídeos',
  demo: 'Demos',
  stream: 'Streams',
  faceit: 'Jugadores FACEIT',
};

export type DesktopPaletteRow = {
  key: string;
  group: DesktopPaletteGroup;
  title: string;
  subtitle: string;
  href: string;
};

type DesktopPaletteAction = {
  title: string;
  keywords: string;
  subtitle: string;
  href: string;
};

const DESKTOP_ACTIONS: readonly DesktopPaletteAction[] = [
  {
    title: 'Crear Short',
    keywords: 'vertical 9:16 video nuevo auto-shorts lote',
    subtitle: 'Nuevo vídeo vertical 9:16 desde demo',
    href: SHORTS_HREF,
  },
  {
    title: 'Crear demo completa',
    keywords: 'video largo 16:9 pov hud voz equipo bo3 bo5',
    subtitle: 'Partida entera 16:9 con HUD y voz',
    href: LONG_VIDEOS_HREF,
  },
  {
    title: 'Importar stream o VOD',
    keywords: 'clips stream twitch youtube kick mp4 resumen momentos',
    subtitle: 'Recortar jugadas o momentos de directo',
    href: STREAMS_HREF,
  },
  {
    title: 'Abrir Mis vídeos',
    keywords: 'visor biblioteca renders publicar youtube mp4',
    subtitle: 'Revisar renders y preparar publicación',
    href: RESULTS_HREF,
  },
  {
    title: 'Seguir jugador FACEIT',
    keywords: 'faceit elo perfil descargar demo',
    subtitle: 'Buscar jugadores y bajar demos recientes',
    href: FACEIT_PLAYERS_HREF,
  },
  {
    title: 'Gestionar almacenamiento',
    keywords: 'espacio disco gb borrar demos cache',
    subtitle: 'Liberar espacio de demos y vídeos',
    href: STORAGE_HREF,
  },
  {
    title: 'Abrir ajustes',
    keywords: 'configuracion settings steam grabacion hlae cs2 voz teamspeak',
    subtitle: 'Grabación, Steam, voz y asistentes',
    href: '/settings',
  },
];

const DESKTOP_SECTIONS: readonly { title: string; keywords: string; href: string }[] = [
  { title: 'Borradores', keywords: 'retomar continuar pendientes guardados', href: DRAFTS_HREF },
  ...NAV_SECTIONS.filter((item) => item.area === 'analyze' && item.href !== FACEIT_PLAYERS_HREF)
    .map(({ label, href }) => ({ title: label, href, keywords: 'analizar análisis ' + href.slice(1) })),
  { title: 'Inicio', keywords: 'home centro mando importar soltar', href: '/inicio' },
  { title: 'Mis vídeos', keywords: 'visor biblioteca renders', href: RESULTS_HREF },
  { title: 'Demo completa', keywords: 'largo 16:9 pov', href: LONG_VIDEOS_HREF },
  { title: 'Short', keywords: 'vertical 9:16 lote', href: SHORTS_HREF },
  { title: 'Clips de stream', keywords: 'twitch youtube kick vod', href: STREAMS_HREF },
  { title: 'Jugadores FACEIT', keywords: 'jugadores elo ranking', href: FACEIT_PLAYERS_HREF },
  { title: 'Almacenamiento', keywords: 'disco espacio archivos', href: STORAGE_HREF },
  { title: 'Ajustes', keywords: 'preferencias configuracion', href: '/settings' },
];

function matchesWords(text: string, query: string): boolean {
  const foldedQuery = foldSearch(query);
  if (foldedQuery === '') return true;
  const words = foldedQuery.split(' ').filter((word) => word !== '');
  const folded = foldSearch(text);
  return words.every((word) => folded.includes(word));
}

export function desktopPaletteLocalRows(query: string): DesktopPaletteRow[] {
  const actions: DesktopPaletteRow[] = DESKTOP_ACTIONS.filter((item) =>
    matchesWords(`${item.title} ${item.keywords} ${item.subtitle}`, query),
  ).map((item) => ({
    key: `action:${item.href}:${item.title}`,
    group: 'action',
    title: item.title,
    subtitle: item.subtitle,
    href: item.href,
  }));

  if (foldSearch(query) === '') return actions;

  const seenHrefs = new Set(actions.map((row) => row.href));
  const sections: DesktopPaletteRow[] = DESKTOP_SECTIONS.filter(
    (section) => !seenHrefs.has(section.href) && matchesWords(`${section.title} ${section.keywords}`, query),
  ).map((section) => ({
    key: `section:${section.href}`,
    group: 'section',
    title: section.title,
    subtitle: 'Ir a la sección',
    href: section.href,
  }));

  return [...actions, ...sections];
}

export type DesktopPaletteSources = {
  drafts?: readonly DraftCard[];
  videos: readonly Video[];
  matches: readonly Match[];
  streams: readonly StreamJob[];
  faceitPlayers: readonly FaceitFollowedPlayer[];
};

const MAX_ITEMS_PER_GROUP = 6;

const VIDEO_STATUS_LABEL: Record<Video['status'], string> = {
  queued: 'En cola',
  recording: 'Grabando',
  composing: 'Editando',
  ready: 'Listo',
  failed: 'Fallido',
};

export function desktopPaletteEntityRows(query: string, sources: DesktopPaletteSources): DesktopPaletteRow[] {
  if (foldSearch(query) === '') return [];

  const videoRows: DesktopPaletteRow[] = [];
  for (const video of sources.videos) {
    const mapLabel = prettyMapName(video.map);
    const searchBlob = `${video.title} ${mapLabel} ${video.targetName ?? ''} ${video.editConfig?.format === 'landscape-16x9' ? 'demo completa 16:9' : 'short 9:16'}`;
    if (!matchesWords(searchBlob, query)) continue;
    const formatLabel = video.editConfig?.format === 'landscape-16x9' ? 'Demo completa' : 'Short';
    const parts = [formatLabel, mapLabel, video.targetName, VIDEO_STATUS_LABEL[video.status]].filter(
      (part): part is string => typeof part === 'string' && part !== '',
    );
    videoRows.push({
      key: `video:${video.id}`,
      group: 'video',
      title: video.title,
      subtitle: parts.join(' · '),
      href: video.status === 'ready' && video.editConfig?.format !== 'landscape-16x9' ? visorHref(demoVisorEntryId(video.id)) : RESULTS_HREF,
    });
    if (videoRows.length >= MAX_ITEMS_PER_GROUP) break;
  }

  const demoRows: DesktopPaletteRow[] = [];
  for (const match of sources.matches) {
    const mapLabel = prettyMapName(match.map);
    const searchBlob = `${mapLabel} ${match.player ?? ''} ${match.score}`;
    if (!matchesWords(searchBlob, query)) continue;
    const isScannedOnly = match.status === 'scanned';
    demoRows.push({
      key: `demo:${match.id}`,
      group: 'demo',
      title: match.player ? `${mapLabel} · ${match.player}` : mapLabel || 'Demo CS2',
      subtitle: [match.score, isScannedOnly ? 'Elegir jugador' : 'Preparar vídeo'].filter(Boolean).join(' · '),
      href: isScannedOnly ? flowHref('short', { job: match.id }) : produceHref(match.id, 'short'),
    });
    if (demoRows.length >= MAX_ITEMS_PER_GROUP) break;
  }

  const streamRows: DesktopPaletteRow[] = [];
  for (const stream of sources.streams) {
    const title = stream.title?.trim() || 'Proyecto de stream';
    const searchBlob = `${title} ${stream.source_url ?? ''} ${stream.source_kind ?? ''}`;
    if (!matchesWords(searchBlob, query)) continue;
    streamRows.push({
      key: `stream:${stream.id}`,
      group: 'stream',
      title,
      subtitle: stream.source_kind === 'vod' ? 'VOD de stream' : 'Clip de stream',
      href: streamEditorHref(stream.id),
    });
    if (streamRows.length >= MAX_ITEMS_PER_GROUP) break;
  }

  const faceitRows: DesktopPaletteRow[] = [];
  for (const player of sources.faceitPlayers) {
    const searchBlob = `${player.nickname} ${player.country ?? ''}`;
    if (!matchesWords(searchBlob, query)) continue;
    const parts = [
      player.skill_level !== undefined ? `Nivel ${player.skill_level}` : null,
      player.elo !== undefined ? `${player.elo} ELO` : null,
    ].filter((part): part is string => part !== null);
    faceitRows.push({
      key: `faceit:${player.id}`,
      group: 'faceit',
      title: player.nickname,
      subtitle: parts.join(' · '),
      href: `${FACEIT_PLAYERS_HREF}?jugador=${encodeURIComponent(player.id)}`,
    });
    if (faceitRows.length >= MAX_ITEMS_PER_GROUP) break;
  }

  const draftRows = (sources.drafts ?? [])
    .filter((draft) => matchesWords('borrador retomar ' + draft.title + ' ' + draft.sourceTitle + ' ' + draft.kindLabel, query))
    .slice(0, MAX_ITEMS_PER_GROUP)
    .map((draft): DesktopPaletteRow => ({
      key: draft.key, group: 'draft', title: draft.title, subtitle: draft.kindLabel + ' · ' + draft.subtitle, href: draft.href,
    }));
  return [...draftRows, ...videoRows, ...demoRows, ...streamRows, ...faceitRows];
}
