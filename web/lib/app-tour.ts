import { LONG_VIDEOS_HREF, SHORTS_HREF, STREAMS_HREF } from './clips/routes.ts';
import { isPathAvailable, type Edition } from './edition-routes.ts';
import { sidebarFooterEntriesFor, sidebarGroupsFor } from './nav-groups.ts';
import { sectionForPath } from './nav.ts';
import { BRAND_NAME } from './product-name.ts';

export const TOUR_TITLE = `Guía de ${BRAND_NAME}`;

export interface TourPoint {
  readonly term: string;
  readonly text: string;
}

export interface TourPicture {
  readonly src: `/help/${string}.webp`;
  readonly alt: string;
  readonly caption: string;
}

interface ChapterHead {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  readonly link?: { readonly href: string; readonly label: string };
}

export interface PictureChapter extends ChapterHead {
  readonly pictures: readonly TourPicture[];
}

export interface TextChapter extends ChapterHead {
  readonly kicker: string;
  readonly lead: string;
  readonly points: readonly TourPoint[];
}

export type TourChapter = PictureChapter | TextChapter;

const MATCH_PICTURE: TourPicture = {
  src: '/help/match.webp',
  alt: 'Pantalla «¿Qué partida?» con una partida de Dust2 y el botón «Añadir partida»',
  caption: 'Elige la partida o añade una.',
};

const FULL_MATCH_PICTURE: TourPicture = { ...MATCH_PICTURE, src: '/help/full-match.webp' };

const PLAYER_PICTURE: TourPicture = {
  src: '/help/player.webp',
  alt: 'Pantalla «¿Quién sale en el vídeo?» con los jugadores de los dos equipos',
  caption: 'Toca al jugador que protagoniza el vídeo.',
};

const FULL_PLAYER_PICTURE: TourPicture = { ...PLAYER_PICTURE, src: '/help/full-player.webp' };

export const STUDIO_CHAPTERS: readonly PictureChapter[] = [
  {
    id: 'full',
    label: 'Demo completa',
    title: 'La partida entera desde un jugador',
    pictures: [
      FULL_MATCH_PICTURE,
      FULL_PLAYER_PICTURE,
      {
        src: '/help/full-ready.webp',
        alt: 'Pantalla de la demo completa con un ejemplo del HUD y los diseños para elegir',
        caption: 'Elige el HUD y graba.',
      },
    ],
    link: { href: LONG_VIDEOS_HREF, label: 'Ir a Demo completa' },
  },
  {
    id: 'short',
    label: 'Short',
    title: 'Las mejores jugadas en vertical',
    pictures: [
      MATCH_PICTURE,
      PLAYER_PICTURE,
      {
        src: '/help/short-ready.webp',
        alt: 'Pantalla del Short con las jugadas elegidas y los estilos de montaje',
        caption: 'Elige un estilo y graba.',
      },
    ],
    link: { href: SHORTS_HREF, label: 'Ir a Short' },
  },
  {
    id: 'streams',
    label: 'Clips de stream',
    title: 'Tus directos convertidos en Shorts',
    pictures: [
      {
        src: '/help/stream-link.webp',
        alt: 'Pantalla «Pega el enlace de tu directo»',
        caption: 'Pega el enlace o elige un vídeo.',
      },
      {
        src: '/help/stream-plays.webp',
        alt: 'Pantalla «Toca las que te gusten» con dos jugadas marcadas',
        caption: 'Toca las jugadas que te gusten.',
      },
      {
        src: '/help/stream-face.webp',
        alt: 'Pantalla de cámara con el vídeo del directo y una vista del Short',
        caption: 'Toca tu cara, o di que no sales.',
      },
    ],
    link: { href: STREAMS_HREF, label: 'Ir a Clips de stream' },
  },
];

function webWelcomeChapter(rail: string): TextChapter {
  return {
    id: 'welcome',
    kicker: BRAND_NAME,
    label: `Qué es ${BRAND_NAME}`,
    title: 'Analiza tus partidas de CS2 con tu equipo',
    lead: 'Sube el análisis de tus demos desde el navegador para estudiar rondas, estadísticas, patrones, libreta e informes en un espacio compartido.',
    points: [
      {
        term: 'Escaneo en tu navegador',
        text: 'Tu navegador procesa las demos .dem, .dem.zst y .dem.gz localmente y solo sube el resultado del análisis: el archivo de vídeo o demo no sale de tu equipo.',
      },
      {
        term: 'Espacio compartido',
        text: 'Todos los miembros de tu espacio ven y editan las mismas partidas, jugadas de la libreta, tácticas e informes.',
      },
      {
        term: 'Esta guía',
        text: `Recorre las secciones de análisis (${rail}) y, al pie, Importar demos, Mi espacio, Cuenta y Ajustes. Vuelve a abrirla con el botón «Guía» de la barra superior.`,
      },
    ],
  };
}

const SETTINGS_CHAPTER: TextChapter = {
  id: 'settings',
  kicker: 'Ajustes',
  label: 'Ajustes',
  title: 'Apariencia y densidad',
  lead: 'Personaliza el tema claro u oscuro y la densidad de las tablas y paneles en tu navegador.',
  points: [
    {
      term: 'Tema y densidad',
      text: 'Elige entre tema claro, oscuro o del sistema, y alterna entre densidad cómoda o compacta para pantallas más pequeñas.',
    },
    {
      term: 'Cuenta y espacio',
      text: 'Gestiona tus claves para asistentes MCP, sesiones activas e invitaciones desde Mi espacio y Cuenta en el pie de la barra lateral.',
    },
  ],
  link: { href: '/settings', label: 'Ir a Ajustes' },
};

export const CLIPMIND_CHAPTERS: readonly TextChapter[] = [
  {
    id: 'matches',
    kicker: 'Partidas',
    label: 'Partidas',
    title: 'Tus partidas, analizadas ronda a ronda',
    lead:
      'Importa varias demos a la vez: todas forman la biblioteca de tu espacio. Cada demo se analiza una sola vez y queda guardada con sus equipos, jugadores y rondas.',
    points: [
      {
        term: 'Rondas clasificadas',
        text: 'Cada ronda por tipo de compra (pistola, eco, semi, force, full) y por patrón de ataque o defensa, con etiquetas como ace o post-plant.',
      },
      {
        term: 'Tendencias',
        text: `Cómo juega cada equipo. Con pocas rondas se avisa de que aún no es una tendencia.`,
      },
      {
        term: 'Del análisis a la repetición',
        text: 'Desde una ronda, una jugada o una fila de un informe abres el Replay 2D en ese momento.',
      },
      {
        term: 'Series',
        text: 'Junta los mapas de un BO3 o un BO5 y apunta su veto, si lo conoces.',
      },
    ],
    link: { href: '/partidas', label: 'Ir a Partidas' },
  },
  {
    id: 'replay',
    kicker: 'Replay 2D',
    label: 'Replay 2D',
    title: 'Cada ronda, sobre el mapa',
    lead:
      'Abre una partida y revive sus rondas con todos los jugadores a la vez. Desde un equipo, una jugada o un informe llegas a las mismas rondas con el filtro ya puesto.',
    points: [
      {
        term: 'Repetición',
        text: 'Reproduce la ronda con su línea de tiempo, las bajas, las granadas y la bomba. Superpón varias rondas para compararlas.',
      },
      {
        term: 'Mapa de calor',
        text: 'Dónde se coloca cada lado, dónde muere y dónde cae su utilidad.',
      },
      {
        term: 'Notas y dibujos',
        text: 'Dibuja sobre el mapa y deja una nota anclada al momento para enseñarla al equipo.',
      },
    ],
    link: { href: '/replay', label: 'Ir al Replay 2D' },
  },
  {
    id: 'patterns',
    kicker: 'Buscador de patrones',
    label: 'Buscador de patrones',
    title: 'Lo que un equipo repite, sobre el mapa',
    lead: 'Elige un equipo y busca en sus rondas granadas, posiciones de jugadores y patrones que se repiten.',
    points: [
      {
        term: 'Dibuja la búsqueda',
        text: 'Marca zonas del mapa: dónde cae una granada o dónde está un jugador. Solo quedan las rondas que lo cumplen.',
      },
      {
        term: 'Al Replay 2D',
        text: 'Las granadas que encuentras se abren superpuestas en el Replay 2D.',
      },
    ],
    link: { href: '/patrones', label: 'Ir al Buscador de patrones' },
  },
  {
    id: 'teams',
    kicker: 'Equipos',
    label: 'Equipos',
    title: 'La ficha de cada equipo',
    lead:
      'Cada equipo tiene su ficha con su plantilla por fecha, sus partidas y su rendimiento por mapa. Sus pestañas Playbook, Preparar y Veto reúnen lo que necesitas para preparar un rival.',
    points: [
      {
        term: 'Desde tus demos',
        text: 'Los equipos salen del nombre de clan de cada demo. Si uno sale mal, corrígelo en la partida y se recuerda.',
      },
      {
        term: 'Alias y fusiones',
        text: 'Un mismo equipo con dos nombres se fusiona en uno, y sus alias resuelven las demos que lleguen después.',
      },
      {
        term: 'Mapas y veto',
        text: 'El historial por mapa cuenta resultados, rondas por lado, pistolas, picks y bans. El simulador de veto recomienda cada paso de un BO1, BO2, BO3 o BO5 contra un rival y explica por qué.',
      },
    ],
    link: { href: '/equipos', label: 'Ir a Equipos' },
  },
  {
    id: 'players',
    kicker: 'Jugadores',
    label: 'Jugadores',
    title: 'La ficha de cada jugador',
    lead:
      'Cada nombre de una plantilla, una partida o un informe abre su ficha: nicks, equipos por fecha, partidas, rol y métricas avanzadas frente a la media de la biblioteca.',
    points: [
      {
        term: 'Un jugador, varios nicks',
        text: 'Se reconoce al jugador por su SteamID, así que sus nicks y sus equipos se juntan en una sola ficha.',
      },
      {
        term: 'Rol y posiciones',
        text: 'El rol sale de dónde juega en los primeros segundos de cada ronda, por mapa y por lado.',
      },
    ],
    link: { href: '/jugadores', label: 'Ir a Jugadores' },
  },
  {
    id: 'ranking',
    kicker: 'Ranking',
    label: 'Ranking',
    title: 'Quién juega mejor un rol en un mapa',
    lead:
      'Elige un mapa y un rol, como el lurker de B en Anubis, un periodo y un nivel de demos, y mira quién tiene mejor rating. Desde su fila abres sus rondas en el Replay 2D.',
    points: [
      {
        term: 'Rol por lado',
        text: 'El rol se lee de dónde está cada jugador en los primeros segundos de cada ronda: ancla o rotador en CT, lurker, medio lurker o pack en T.',
      },
      {
        term: 'Fijados',
        text: 'Fija a los jugadores que sigues: salen siempre arriba, aunque el filtro los deje sin rondas.',
      },
      {
        term: 'Sus rondas',
        text: 'Cada fila abre en el Replay 2D las rondas más recientes de ese jugador dentro del filtro.',
      },
    ],
    link: { href: '/ranking', label: 'Ir al Ranking' },
  },
  {
    id: 'libreta',
    kicker: 'Libreta',
    label: 'Libreta',
    title: 'El plan de tu equipo, en un sitio',
    lead:
      'Jugadas, lineups, roles, llamadas y callouts propios. Lo que sale de las demos se rellena solo y tú decides qué se usa.',
    points: [
      {
        term: 'Jugadas',
        text: 'Guarda una ronda como jugada, deja que se encuentren las que un equipo repite o escribe una a mano. Cada una lleva su estado y sus etiquetas.',
      },
      {
        term: 'Con su evidencia',
        text: 'Cada jugada enlaza a las rondas de ejemplo de las que sale, y sus humos se comparan con el catálogo de lineups.',
      },
      {
        term: 'Compartir',
        text: 'Todos los miembros de tu espacio la ven y la editan.',
      },
    ],
    link: { href: '/libreta', label: 'Ir a la Libreta' },
  },
  {
    id: 'tactics',
    kicker: 'Editor de tácticas',
    label: 'Editor de tácticas',
    title: 'Describe una táctica y mira cuándo la juegan',
    lead: 'Parte de las rondas de un equipo en un mapa y un lado. Cada condición que añades deja solo las rondas que la cumplen.',
    points: [
      {
        term: 'Sobre el mapa',
        text: 'Las condiciones se marcan en zonas del mapa, y cada una muestra cuántas rondas quedan.',
      },
      {
        term: 'A la Libreta',
        text: 'Al guardar, la jugada queda en la Libreta con la combinación en las notas y sus primeras rondas de ejemplo.',
      },
    ],
    link: { href: '/tacticas/nueva', label: 'Ir al Editor de tácticas' },
  },
  {
    id: 'pro-lineups',
    kicker: 'Lineups pro',
    label: 'Lineups pro',
    title: 'Las granadas que repiten los pros',
    lead: 'Humos, flashes, molotovs y HE leídos cada día de las demos de partidas pro, mapa a mapa y ordenados por uso.',
    points: [
      {
        term: 'En el radar',
        text: 'Elige dónde quieres que caiga la granada y verás cada sitio desde el que la lanzan los pros, con su técnica, su vídeo y su posición.',
      },
      {
        term: 'Con su uso pro',
        text: 'Qué equipos y jugadores lo tiran, en qué momento de la ronda, con qué otras granadas y si esas rondas se ganan.',
      },
      {
        term: 'A la Libreta',
        text: 'Guárdalo en la Libreta de tu equipo.',
      },
    ],
    link: { href: '/lineups', label: 'Ir a Lineups pro' },
  },
  {
    id: 'reports',
    kicker: 'Informes',
    label: 'Informes',
    title: 'Informes de scouting para el coach',
    lead:
      'Elige un rival y las partidas que quieres leer: el informe junta sus pistolas, defaults, setups, ejecuciones, economía, AWP y aperturas.',
    points: [
      {
        term: 'Con evidencia',
        text: 'Cada fila enlaza a sus rondas de ejemplo, que abren el replay en la ronda y el tick exactos.',
      },
      {
        term: 'Para compartir',
        text: 'Exporta el informe como HTML o guárdalo en PDF, con las notas del coach al principio.',
      },
      {
        term: 'De tu biblioteca',
        text: 'El informe se genera a partir de las demos de tu espacio.',
      },
    ],
    link: { href: '/informes', label: 'Ir a Informes' },
  },
  SETTINGS_CHAPTER,
];

export function tourChaptersFor(edition: Edition): readonly TourChapter[] {
  if (edition !== 'web') return STUDIO_CHAPTERS;
  const groups = sidebarGroupsFor(edition);
  const railed = new Set<string>(
    [...groups.flatMap((group) => group.entries), ...sidebarFooterEntriesFor(edition)].map((entry) => entry.href),
  );
  const shown = CLIPMIND_CHAPTERS.filter((chapter) => {
    const path = chapter.link?.href.split(/[?#]/)[0];
    if (path === undefined || !isPathAvailable(path, edition)) return false;
    const section = sectionForPath(path);
    return section !== null && railed.has(section.href);
  });
  return [webWelcomeChapter(groups.map((group) => group.label).join(', ')), ...shown];
}
