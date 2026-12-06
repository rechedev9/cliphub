export type PublishTipFormat = '9:16' | '16:9';

export type PublishTipPlatform = 'shorts' | 'youtube-16x9' | 'tiktok-reels' | 'timing-rules';

export type PublishTipItem = {
  id: string;
  category: 'hook' | 'retention' | 'titles' | 'hashtags' | 'timing' | 'avoid' | 'metrics';
  label: string;
  text: string;
};

export type PublishTipGuide = {
  platform: PublishTipPlatform;
  title: string;
  summary: string;
  recommendedForFormat: boolean;
  items: readonly PublishTipItem[];
};

const SHORTS_ITEMS: readonly PublishTipItem[] = [
  {
    id: 'shorts-hook',
    category: 'hook',
    label: 'Gancho en 1 s',
    text: 'Abre con la acción: la primera kill o el clutch en el primer segundo, sin compra ni menús.',
  },
  {
    id: 'shorts-retention',
    category: 'retention',
    label: 'Ritmo y bucle',
    text: 'Corta todo lo que pase entre kills y haz que el final encadene con el principio.',
  },
  {
    id: 'shorts-music',
    category: 'avoid',
    label: 'Música y duración',
    text: 'No pases de 60 s si la música puede recibir una reclamación: el Short se bloquea en todo el mundo.',
  },
  {
    id: 'shorts-context',
    category: 'titles',
    label: 'Contexto propio',
    text: 'Añade ronda, economía o 1vsX y no repitas la misma plantilla en cada vídeo.',
  },
  {
    id: 'shorts-related',
    category: 'retention',
    label: 'Vídeo relacionado',
    text: 'Enlaza tu demo completa de esa misma partida en «Vídeo relacionado» para arrastrar retención.',
  },
  {
    id: 'shorts-metrics',
    category: 'metrics',
    label: 'Qué medir',
    text: 'Mira «Visto frente a deslizado» y vistas comprometidas frente a la media de tu canal.',
  },
];

const YOUTUBE_16X9_ITEMS: readonly PublishTipItem[] = [
  {
    id: 'yt-promise',
    category: 'titles',
    label: 'Título y miniatura',
    text: 'Nombra jugador, equipo, mapa, evento y jugada («Ace de X en Mirage, final de Y») prometiendo justo lo que pasa.',
  },
  {
    id: 'yt-test',
    category: 'titles',
    label: 'Test & Compare',
    text: 'Prueba hasta 3 títulos o miniaturas durante 2 semanas; si no arranca, cámbialos.',
  },
  {
    id: 'yt-chapters',
    category: 'retention',
    label: 'Capítulos y pantalla final',
    text: 'Pon capítulos con nombre en la descripción (ronda y jugada) y usa la pantalla final para llevar a otro vídeo tuyo.',
  },
  {
    id: 'yt-metrics',
    category: 'metrics',
    label: 'Qué medir',
    text: 'Evalúa CTR de impresiones, duración media y retención comparando con la media de tu propio canal.',
  },
];

const TIKTOK_REELS_ITEMS: readonly PublishTipItem[] = [
  {
    id: 'tt-hook',
    category: 'hook',
    label: 'Primeros 2 segundos',
    text: 'Arranca directo en el duelo o clutch; evita fades largos y pantallas vacías al inicio.',
  },
  {
    id: 'tt-safezone',
    category: 'retention',
    label: 'Zona segura 9:16',
    text: 'Comprueba la capa de plataforma en el Visor para que los botones laterales y la descripción no tapen el kill feed.',
  },
  {
    id: 'tt-hashtags',
    category: 'hashtags',
    label: 'Etiquetas concretas',
    text: 'Usa 3–5 etiquetas útiles (CS2, mapa, jugador o torneo) en lugar de saturar la descripción.',
  },
];

const TIMING_RULES_ITEMS: readonly PublishTipItem[] = [
  {
    id: 'timing-window',
    category: 'timing',
    label: 'Cuándo publicar',
    text: 'Publica pocas horas después de un partido de Major, un parche o un clutch viral; la hora del día importa menos que la frescura.',
  },
  {
    id: 'timing-distribution',
    category: 'timing',
    label: 'Dónde moverlo',
    text: 'Comparte el vídeo en Discord, Reddit o X y pide Hype a tu comunidad en los primeros 7 días.',
  },
  {
    id: 'avoid-duplicates',
    category: 'avoid',
    label: 'Sin lotes repetidos',
    text: 'No subas tandas de vídeos casi iguales seguidos ni uses clips de retransmisiones de torneo o streamers: graba desde demos.',
  },
  {
    id: 'avoid-policy',
    category: 'avoid',
    label: 'Reglas de plataforma',
    text: 'Evita enlaces a apuestas de skins o case opening, y declara la voz sintética si recrea a un caster o jugador.',
  },
];

const GUIDE_MAP: Record<PublishTipPlatform, Omit<PublishTipGuide, 'recommendedForFormat'>> = {
  shorts: {
    platform: 'shorts',
    title: 'YouTube Shorts',
    summary: 'Gancho inmediato, corte seco entre kills y enlace a la demo completa.',
    items: SHORTS_ITEMS,
  },
  'youtube-16x9': {
    platform: 'youtube-16x9',
    title: 'YouTube 16:9',
    summary: 'Promesa clara entre título y miniatura, capítulos por ronda y pantalla final.',
    items: YOUTUBE_16X9_ITEMS,
  },
  'tiktok-reels': {
    platform: 'tiktok-reels',
    title: 'TikTok y Reels',
    summary: 'Zona segura limpia para 9:16, gancho instantáneo y hashtags específicos.',
    items: TIKTOK_REELS_ITEMS,
  },
  'timing-rules': {
    platform: 'timing-rules',
    title: 'Timing y reglas',
    summary: 'Ventana de actualidad, difusión inicial y qué evitar para no limitar alcance.',
    items: TIMING_RULES_ITEMS,
  },
};

export function defaultPublishTipPlatform(format: PublishTipFormat): PublishTipPlatform {
  return format === '9:16' ? 'shorts' : 'youtube-16x9';
}

export function selectPublishTips(input: {
  format: PublishTipFormat;
  platform?: PublishTipPlatform;
}): {
  active: PublishTipGuide;
  tabs: readonly PublishTipGuide[];
} {
  const recommended = defaultPublishTipPlatform(input.format);
  const selected = input.platform ?? recommended;
  const order: readonly PublishTipPlatform[] =
    input.format === '9:16'
      ? ['shorts', 'tiktok-reels', 'youtube-16x9', 'timing-rules']
      : ['youtube-16x9', 'shorts', 'tiktok-reels', 'timing-rules'];

  const tabs: PublishTipGuide[] = order.map((key) => ({
    ...GUIDE_MAP[key],
    recommendedForFormat: key === recommended || (input.format === '9:16' && key === 'tiktok-reels'),
  }));

  const active = tabs.find((tab) => tab.platform === selected) ?? tabs[0];
  return { active, tabs };
}
