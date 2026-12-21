import { FACEIT_PLAYERS_HREF, LONG_VIDEOS_HREF, RESULTS_HREF, SHORTS_HREF } from './clips/routes.ts';
import { isPathAvailable, type Edition } from './edition-routes.ts';
import { SIDEBAR_GROUPS, sidebarFooterEntriesFor, sidebarGroupsFor } from './nav-groups.ts';
import { sectionForPath } from './nav.ts';
import { BRAND_NAME } from './product-name.ts';

export const TOUR_TITLE = `Guía de ${BRAND_NAME}`;

export interface TourPoint {
  readonly term: string;
  readonly text: string;
}

export interface TourChapter {
  readonly id: string;
  readonly kicker: string;
  readonly label: string;
  readonly title: string;
  readonly lead: string;
  readonly points: readonly TourPoint[];
  readonly link?: { readonly href: string; readonly label: string };
}

const WELCOME_LEAD =
  `${BRAND_NAME} convierte una demo de CS2 en un Short vertical o en una demo completa grabada desde la vista real de un jugador.`;

function welcomeChapter(rail: string, extra: string, guideTrigger = 'el botón «Guía» de la barra superior'): TourChapter {
  return {
    id: 'welcome',
    kicker: BRAND_NAME,
    label: `Qué es ${BRAND_NAME}`,
    title: 'De tus partidas de CS2 a vídeos listos para subir',
    lead: `${WELCOME_LEAD} ${extra}`,
    points: [
      {
        term: 'Todo en tu PC',
        text: `Las demos se analizan, graban y editan en este equipo. No necesitas cuenta de ${BRAND_NAME} y tus archivos no se suben a ningún sitio.`,
      },
      {
        term: 'Grabación real',
        text: `${BRAND_NAME} abre CS2 y graba la partida con HLAE, como un vídeo capturado a mano, pero sin que tengas que hacerlo tú.`,
      },
      {
        term: 'Esta guía',
        text: `Recorre la barra lateral en su orden: ${rail} y, al pie, Almacenamiento y Ajustes. Vuelve a abrirla con ${guideTrigger}.`,
      },
    ],
  };
}

function webWelcomeChapter(rail: string): TourChapter {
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

export const TOUR_CHAPTERS: readonly TourChapter[] = [
  welcomeChapter(SIDEBAR_GROUPS.map((group) => group.label).join(', '), 'También recorta tus streams en Shorts y analiza demos como un analista de equipo.'),
  {
    id: 'home',
    kicker: 'Inicio',
    label: 'Inicio',
    title: 'Elige qué quieres crear',
    lead: 'Inicio es lo primero que ves al abrir la aplicación: un acceso directo a cada formato.',
    points: [
      {
        term: 'Un formato por tarjeta',
        text: 'Demo completa, Short o Clips de stream. Pulsa una tarjeta y entras en su flujo, paso a paso.',
      },
      {
        term: 'Vuelve cuando quieras',
        text: 'Inicio está arriba en la barra lateral y en el logo.',
      },
    ],
    link: { href: '/inicio', label: 'Ir a Inicio' },
  },
  {
    id: 'load',
    kicker: 'Crear',
    label: 'Cargar una demo',
    title: 'Todo empieza con una demo',
    lead:
      'Cada formato tiene su sección en la barra lateral: «Demo completa» y «Short». Las dos empiezan igual: cargas una demo y eliges el jugador desde cuya vista se grabará el vídeo.',
    points: [
      {
        term: 'Suelta tu demo',
        text: 'Arrastra una demo .dem, .dem.zst, .zip o .rar. Si juegas en FACEIT, descarga la demo desde la sala de la partida y cárgala aquí.',
      },
      {
        term: 'Importar desde Steam',
        text: 'Pega el código de partida (CSGO-…), pulsa «Comprobar» y «Descargar demo». Con Steam conectado en Ajustes verás también tus partidas recientes.',
      },
      {
        term: 'Elegir jugador',
        text: `${BRAND_NAME} escanea la demo y te muestra los diez jugadores con su rating, ADR, KAST y HS %. Elige de quién será el vídeo.`,
      },
      {
        term: 'Series',
        text: 'Si cargas varias demos de un mismo bo3 o bo5, se agrupan en una serie: eliges al jugador una vez y creas un vídeo por mapa.',
      },
      {
        term: 'Elige una demo',
        text: 'Las demos que ya analizaste quedan en la lista de cada sección, para crear otro vídeo sin volver a cargarlas.',
      },
    ],
  },
  {
    id: 'full',
    kicker: 'Demo completa',
    label: 'Demo completa',
    title: 'La partida entera desde un jugador',
    lead:
      'La demo completa 16:9 graba todas las rondas desde la vista del jugador, con el audio de la partida equilibrado automáticamente y sin música de fondo.',
    points: [
      {
        term: 'HUD de la partida',
        text: 'Elige entre doce diseños de retransmisión o el HUD original de CS2, y activa el POV original 1:1 con TrueView.',
      },
      {
        term: 'Sonido',
        text: 'Puedes incluir las voces del equipo. El volumen se nivela solo para que el vídeo suene bien de principio a fin.',
      },
      {
        term: 'Entre rondas y overlays',
        text: 'Transiciones entre rondas y rótulos de inicio y final según el origen de la demo: FACEIT, Premier, Profesional o local.',
      },
      {
        term: 'Intro, sponsor y outro',
        text: 'Añade tus propios MP4 al principio y al final, y un vídeo de sponsor que se reproduce después de la ronda 2 si tienes sus derechos de uso.',
      },
    ],
    link: { href: LONG_VIDEOS_HREF, label: 'Ir a Demo completa' },
  },
  {
    id: 'short',
    kicker: 'Short',
    label: 'Crear un Short',
    title: 'Un Short vertical con las mejores jugadas',
    lead:
      `${BRAND_NAME} encuentra las jugadas del jugador elegido y te guía en cuatro pasos. Al crear, graba cada jugada en CS2 y la monta en un vídeo 9:16.`,
    points: [
      {
        term: 'Elige las jugadas',
        text: '«Elegir las mejores (1 min)» selecciona el mejor minuto por ti. Las rondas de cinco kills llevan la etiqueta ACE.',
      },
      {
        term: 'Estilo',
        text: 'Elige un estilo de montaje y compáralos antes de decidir.',
      },
      {
        term: 'Música',
        text: 'Los cortes caen al ritmo del beat. También puedes crearlo sin música.',
      },
      {
        term: 'Textos y gráficos',
        text: 'Efecto de kill, transiciones, título automático, contador de kills, texto de apertura y cierre, y portada.',
      },
    ],
    link: { href: SHORTS_HREF, label: 'Ir a Short' },
  },
  {
    id: 'streams',
    kicker: 'Clips de stream',
    label: 'Clips de stream',
    title: 'Recorta tus streams en Shorts',
    lead:
      'Pega un enlace de Twitch, YouTube o Kick, o sube un MP4. Esta sección trabaja sobre un vídeo ya grabado, así que no necesita CS2.',
    points: [
      {
        term: 'Elegir momentos',
        text: `Añade las jugadas que ${BRAND_NAME} encuentra o marca tus momentos a mano. En Revisar decides qué momentos van juntos en un Short.`,
      },
      {
        term: 'Ajustar aspecto',
        text: 'Elige «Cámara + juego», «Cámara doble» o «Solo juego» y encuadra tu facecam.',
      },
      {
        term: 'Extras opcionales',
        text: 'Banner con tu nombre de streamer, música y efecto de color.',
      },
      {
        term: 'Borrador automático',
        text: 'Tu edición se guarda en este PC mientras trabajas, así que puedes dejarla y seguir después.',
      },
    ],
    link: { href: '/streams', label: 'Ir a Clips de stream' },
  },
  {
    id: 'deliver',
    kicker: 'Mis vídeos',
    label: 'Descargar y publicar',
    title: 'Tus vídeos, listos para subir',
    lead:
      'Todo lo que creas aparece en «Mis vídeos». Cada vídeo muestra su estado: en cola, grabando, en edición, listo o fallido.',
    points: [
      {
        term: 'Reproducir y descargar',
        text: 'Mira el resultado en la app y descarga el MP4. Si algo falla, puedes reintentarlo o volver a prepararlo.',
      },
      {
        term: 'Asistente de YouTube',
        text: `«Preparar publicación» te propone título, descripción, etiquetas y buenas horas para subirlo. Lo copias y lo subes tú desde YouTube Studio: ${BRAND_NAME} no publica por ti.`,
      },
      {
        term: 'Cambiar la música',
        text: 'En un Short puedes añadir o cambiar la canción sin volver a grabar.',
      },
    ],
    link: { href: RESULTS_HREF, label: 'Ver mis vídeos' },
  },
  {
    id: 'matches',
    kicker: 'Partidas',
    label: 'Partidas',
    title: 'Tus partidas, analizadas ronda a ronda',
    lead:
      'Importa varias demos a la vez o usa las que cargas en Crear: todas forman tu biblioteca. Cada demo se analiza en local una sola vez y queda guardada con sus equipos, jugadores y rondas.',
    points: [
      {
        term: 'Rondas clasificadas',
        text: 'Cada ronda por tipo de compra (pistola, eco, semi, force, full) y por patrón de ataque o defensa, con etiquetas como ace o post-plant.',
      },
      {
        term: 'Tendencias',
        text: `Cómo juega cada equipo. Con pocas rondas ${BRAND_NAME} te avisa de que aún no es una tendencia.`,
      },
      {
        term: 'Del análisis al vídeo',
        text: 'Desde una ronda, una jugada o una fila de un informe: graba el POV de un jugador, monta un vídeo de review con varias rondas o envíalas a un Short. El vídeo sale en Mis vídeos y en la ficha de la partida.',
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
        text: 'Los equipos salen del nombre de clan de cada demo. Si uno sale mal, corrígelo en la partida y Studio lo recuerda.',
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
        text: 'Studio reconoce al jugador por su SteamID, así que sus nicks y sus equipos se juntan en una sola ficha.',
      },
      {
        term: 'Rol y posiciones',
        text: 'El rol sale de dónde juega en los primeros segundos de cada ronda, por mapa y por lado.',
      },
    ],
    link: { href: '/jugadores', label: 'Ir a Jugadores' },
  },
  {
    id: 'faceit-players',
    kicker: 'Jugadores FACEIT',
    label: 'Jugadores FACEIT',
    title: 'Sigue jugadores de FACEIT y saca vídeos de sus partidas',
    lead: 'Una lista de jugadores con su nivel, su ELO y sus últimas partidas, para encontrar la demo de la que sale tu próximo vídeo.',
    points: [
      {
        term: 'Tus listas',
        text: 'Busca un nick o pega la URL de un perfil para seguirlo. Las listas CIS y LATAM ya traen jugadores conocidos de cada región.',
      },
      {
        term: 'Sus partidas',
        text: 'Cada jugador muestra sus partidas recientes con mapa, resultado, K/D y ADR, y el enlace a la sala de FACEIT para descargar la demo.',
      },
    ],
    link: { href: FACEIT_PLAYERS_HREF, label: 'Ir a Jugadores FACEIT' },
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
        text: 'Studio lee dónde está cada jugador en los primeros segundos de cada ronda: ancla o rotador en CT, lurker, medio lurker o pack en T.',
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
      'Jugadas, lineups, roles, llamadas y callouts propios. Studio rellena lo que sale de las demos y tú decides qué se usa.',
    points: [
      {
        term: 'Jugadas',
        text: 'Guarda una ronda como jugada, deja que Studio encuentre las que un equipo repite o escribe una a mano. Cada una lleva su estado y sus etiquetas.',
      },
      {
        term: 'Con su evidencia',
        text: 'Cada jugada enlaza a las rondas de ejemplo de las que sale, y sus humos se comparan con el catálogo de lineups.',
      },
      {
        term: 'Compartir',
        text: 'Exporta la Libreta como fichero JSON e impórtala en el PC de un compañero con Studio.',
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
        term: 'A practicar',
        text: 'Practícalo en CS2 con un clic, o guárdalo en la Libreta de tu equipo.',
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
        term: 'Sin nube',
        text: 'El informe se genera en este PC a partir de tus demos.',
      },
    ],
    link: { href: '/informes', label: 'Ir a Informes' },
  },
  {
    id: 'storage',
    kicker: 'Almacenamiento',
    label: 'Almacenamiento',
    title: 'Encuentra y borra lo que ocupa espacio',
    lead: 'En Almacenamiento ves dónde están tus demos y los vídeos que ha creado Studio, y borras lo que ya no necesitas.',
    points: [
      {
        term: 'Demos en tu PC',
        text: 'Studio busca los archivos .dem en todos tus discos y los agrupa por carpeta. «Mostrar en carpeta» abre el Explorador en ese archivo.',
      },
      {
        term: 'Vídeos de Studio',
        text: 'Todos los MP4 que has creado, por tipo: Shorts, demos completas y clips de stream.',
      },
      {
        term: 'Borrar',
        text: 'Cada archivo tiene su botón «Borrar», que pide confirmación. Borrar no se puede deshacer.',
      },
    ],
    link: { href: '/almacenamiento', label: 'Ir a Almacenamiento' },
  },
  {
    id: 'settings',
    kicker: 'Ajustes',
    label: 'Ajustes',
    title: 'Prepara este PC y tus conexiones',
    lead: 'En Ajustes compruebas que todo está listo para grabar y gestionas las conexiones opcionales.',
    points: [
      {
        term: 'Grabación de demos',
        text: `Comprueba CS2, HLAE y el grabador de ${BRAND_NAME}, y ajusta rutas personalizadas si las tienes en otro sitio.`,
      },
      {
        term: 'Steam',
        text: 'Conecta tu historial para ver tus partidas recientes al cargar una demo. Tu contraseña nunca se guarda.',
      },
      {
        term: 'Motor de vídeo y diagnósticos',
        text: 'Revisa la aceleración por hardware, la versión instalada y decide si compartes diagnósticos de errores.',
      },
    ],
    link: { href: '/settings', label: 'Ir a Ajustes' },
  },
  {
    id: 'capture',
    kicker: 'Captura',
    label: 'Grabación y progreso',
    title: `Mientras ${BRAND_NAME} graba`,
    lead:
      `Para grabar una demo necesitas CS2 instalado en este PC; ${BRAND_NAME} trae su propia copia de HLAE. Puedes cargar demos y preparar vídeos antes de tenerlo todo listo.`,
    points: [
      {
        term: 'Estado de grabación',
        text: 'El indicador al pie de la barra lateral dice si CS2 y HLAE están listos. Púlsalo para ver qué falta.',
      },
      {
        term: 'Progreso en la barra superior',
        text: 'Ahí ves cada trabajo en marcha: descarga, análisis de la demo, REC, montaje y cola.',
      },
      {
        term: 'No toques el juego',
        text: `Durante el REC, CS2 está grabando: deja el juego a ${BRAND_NAME} hasta que termine. Los siguientes vídeos esperan en cola.`,
      },
      {
        term: 'Actualizaciones',
        text: 'Cuando hay una versión nueva aparece «Actualizar». La instalación espera a que terminen la grabación y la edición.',
      },
    ],
    link: { href: '/settings#capture', label: 'Revisar requisitos de grabación' },
  },
];

const DESKTOP_SIDEBAR_ORDER = [
  'Inicio',
  'Mis vídeos',
  'Demo completa',
  'Short',
  'Clips de stream',
  'Jugadores FACEIT',
  'Análisis',
] as const;

const WEB_ONLY_SETTINGS_CHAPTER: TourChapter = {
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

export function tourChaptersFor(edition: Edition): readonly TourChapter[] {
  const groups = sidebarGroupsFor(edition);
  const railed = new Set<string>(
    [...groups.flatMap((group) => group.entries), ...sidebarFooterEntriesFor(edition)].map((entry) => entry.href),
  );
  if (edition === 'web') {
    const shown = TOUR_CHAPTERS.slice(1)
      .filter((chapter) => {
        if (chapter.id === 'capture' || chapter.link === undefined) return false;
        const path = chapter.link.href.split(/[?#]/)[0] ?? chapter.link.href;
        if (!isPathAvailable(path, 'web')) return false;
        const section = sectionForPath(path);
        return section !== null && railed.has(section.href);
      })
      .map((chapter) => (chapter.id === 'settings' ? WEB_ONLY_SETTINGS_CHAPTER : chapter));
    const rail = groups.map((group) => group.label).join(', ');
    return [webWelcomeChapter(rail), ...shown];
  }
  const shown = TOUR_CHAPTERS.slice(1).filter((chapter) => {
    if (chapter.link === undefined) return true;
    const section = sectionForPath(chapter.link.href.split(/[?#]/)[0] ?? chapter.link.href);
    return section !== null && railed.has(section.href);
  });
  return [
    welcomeChapter(
      DESKTOP_SIDEBAR_ORDER.join(', '),
      'También recorta tus streams en Shorts y abre las herramientas de análisis desde el menú Análisis.',
      'el botón de ayuda (?) de la barra superior',
    ),
    ...shown,
  ];
}
