export type NavArea = 'create' | 'analyze' | 'chrome';

export const NAV_AREA_LABEL = {
  create: 'Crear',
  analyze: 'Analizar',
} as const satisfies Record<Exclude<NavArea, 'chrome'>, string>;

export const NAV_SECTIONS = [
  { label: 'Inicio', href: '/inicio', area: 'create' },
  { label: 'Demo completa', href: '/videos-largos', area: 'create' },
  { label: 'Short', href: '/shorts', area: 'create' },
  { label: 'Clips de stream', href: '/streams', area: 'create' },
  { label: 'Mis vídeos', href: '/mis-videos', area: 'create' },
  { label: 'Partidas', href: '/partidas', area: 'analyze' },
  { label: 'Replay 2D', href: '/replay', area: 'analyze' },
  { label: 'Buscador de patrones', href: '/patrones', area: 'analyze' },
  { label: 'Equipos', href: '/equipos', area: 'analyze' },
  { label: 'Jugadores', href: '/jugadores', area: 'analyze' },
  { label: 'Jugadores FACEIT', href: '/jugadores/faceit', area: 'analyze' },
  { label: 'Ranking', href: '/ranking', area: 'analyze' },
  { label: 'Libreta', href: '/libreta', area: 'analyze' },
  { label: 'Editor de tácticas', href: '/tacticas/nueva', area: 'analyze' },
  { label: 'Lineups pro', href: '/lineups', area: 'analyze' },
  { label: 'Informes', href: '/informes', area: 'analyze' },
  { label: 'Almacenamiento', href: '/almacenamiento', area: 'chrome' },
  { label: 'Ajustes', href: '/settings', area: 'chrome' },
] as const satisfies readonly { label: string; href: `/${string}`; area: NavArea }[];

export type NavSection = (typeof NAV_SECTIONS)[number];
export type NavHref = NavSection['href'];

const SECTION_PREFIXES: ReadonlyArray<readonly [prefix: string, href: NavHref]> = [
  ['/series/', '/shorts'],
];

export function navSection(href: NavHref): NavSection {
  const section = NAV_SECTIONS.find((entry) => entry.href === href);
  if (section === undefined) throw new Error(`${href} is not a rail section`);
  return section;
}

function inSection(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function sectionForPath(pathname: string): NavSection | null {
  const owner = SECTION_PREFIXES.find(([prefix]) => pathname.startsWith(prefix))?.[1];
  if (owner !== undefined) return navSection(owner);
  let found: NavSection | null = null;
  for (const section of NAV_SECTIONS) {
    if (inSection(pathname, section.href) && (found === null || section.href.length > found.href.length)) found = section;
  }
  return found;
}

export function isToolPage(pathname: string): boolean {
  return pathname === '/replay' || ['/patrones', '/tacticas'].some((root) => pathname === root || pathname.startsWith(`${root}/`));
}

export const RETIRED_ROUTES = {
  '/clips': '/mis-videos',
  '/onboarding': '/mis-videos',
  '/matches': '/shorts',
  '/upload': '/videos-largos',
  '/full-demo': '/videos-largos',
  '/editor': '/mis-videos',
  '/videos': '/mis-videos',
  '/feed': '/mis-videos',
  '/nube': '/mis-videos',
  '/resultados': '/mis-videos',
  '/ideas': '/inicio',
  '/algoritmos': '/inicio',
  '/players': '/jugadores/faceit',
  '/tactical': '/partidas',
  '/stratbook': '/libreta',
} as const;

export type RetiredRoute = keyof typeof RETIRED_ROUTES;
type SearchValue = string | readonly string[] | undefined;

const RETIRED_WITH_NESTED_PATHS: ReadonlySet<RetiredRoute> = new Set([
  '/algoritmos',
  '/players',
  '/resultados',
  '/stratbook',
  '/tactical',
]);

function isRetiredRoute(path: string): path is RetiredRoute {
  return Object.hasOwn(RETIRED_ROUTES, path);
}

export function retiredRedirect(pathname: string, search: URLSearchParams): string | null {
  if (isRetiredRoute(pathname)) {
    return RETIRED_WITH_NESTED_PATHS.has(pathname) ? retiredHref(pathname, { search: searchRecord(search) }) : RETIRED_ROUTES[pathname];
  }
  const [, head = '', ...rest] = pathname.split('/');
  const from = `/${head}`;
  if (!isRetiredRoute(from) || !RETIRED_WITH_NESTED_PATHS.has(from)) return null;
  return retiredHref(from, { rest: rest.filter((segment) => segment !== ''), search: searchRecord(search) });
}

function searchRecord(search: URLSearchParams): Record<string, readonly string[]> {
  const record: Record<string, string[]> = {};
  for (const [key, value] of search) (record[key] ??= []).push(value);
  return record;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function retiredHref(
  from: RetiredRoute,
  request: { rest?: readonly string[]; search?: Readonly<Record<string, SearchValue>> } = {},
): string {
  const rest = (request.rest ?? []).map((segment) => `/${encodeURIComponent(decodeSegment(segment))}`).join('');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(request.search ?? {})) {
    if (value === undefined) continue;
    for (const entry of typeof value === 'string' ? [value] : value) params.append(key, entry);
  }
  const query = params.toString();
  return `${RETIRED_ROUTES[from]}${rest}${query === '' ? '' : `?${query}`}`;
}
