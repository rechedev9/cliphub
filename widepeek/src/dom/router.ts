export type FaceitRouteKind = 'matchroom' | 'profile' | 'profile_matches' | 'profile_stats' | 'other';

export interface ParsedFaceitRoute {
  kind: FaceitRouteKind;
  locale: string | null;
  game: string | null;
  matchId: string | null;
  nickname: string | null;
  subView: string | null;
  pathname: string;
}

const LOCALE_PREFIX_SOURCE = '[a-z]{2,3}(?:-[a-z0-9]{2,4})*';
const MATCHROOM_RE = new RegExp(
  `^\\/(?:(${LOCALE_PREFIX_SOURCE})\\/)?([a-z0-9_-]+)\\/room\\/([^/?#]+)(?:\\/([^/?#]+))?`,
  'i',
);
const PROFILE_RE = new RegExp(
  `^\\/(?:(${LOCALE_PREFIX_SOURCE})\\/)?players(?:-modal)?\\/([^/?#]+)(?:\\/([^/?#]+))?(?:\\/([^/?#]+))?`,
  'i',
);
const LOCALE_SEGMENT_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,4})*$/i;

const NON_CS2_GAME_SLUGS = new Set([
  'apex',
  'battalion',
  'brawl_stars',
  'chess',
  'clash_royale',
  'cod',
  'csgo',
  'deadlock',
  'dirty_bomb',
  'dota2',
  'ea_fc',
  'fc24',
  'fc25',
  'fifa',
  'fortnite',
  'freefire',
  'halo',
  'hearthstone',
  'krunker',
  'lol',
  'lol_euw',
  'lol_na',
  'marvel_rivals',
  'mlbb',
  'mobile_legends',
  'osu',
  'overwatch',
  'overwatch2',
  'paladins',
  'pubg',
  'quakelive',
  'r6',
  'r6s',
  'rainbow_6',
  'rl',
  'rocket_league',
  'smite',
  'splitgate',
  'starcraft2',
  'tf2',
  'trackmania',
  'valorant',
  'warcraft',
  'warzone',
  'world_of_tanks',
  'wot',
]);

const ALLOWED_NEUTRAL_SECTIONS = new Set([
  'anti-cheat',
  'anticheat',
  'bans',
  'browse',
  'championships',
  'clans',
  'clubs',
  'cs2',
  'dashboard',
  'discover',
  'esports',
  'feed',
  'friends',
  'games',
  'home',
  'hubs',
  'ladders',
  'leaderboard',
  'leaderboards',
  'matchmaking',
  'messages',
  'missions',
  'notifications',
  'organizers',
  'party',
  'play',
  'premium',
  'rankings',
  'ranks',
  'search',
  'settings',
  'shop',
  'stats',
  'support',
  'teams',
  'tournaments',
  'watch',
]);

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isLocaleSegment(segment: string): boolean {
  const lower = segment.toLowerCase();
  if (lower === 'cs2' || NON_CS2_GAME_SLUGS.has(lower) || ALLOWED_NEUTRAL_SECTIONS.has(lower)) {
    return false;
  }
  return LOCALE_SEGMENT_RE.test(lower);
}

const KNOWN_PROFILE_TABS = new Set([
  'stats',
  'matches',
  'friends',
  'hubs',
  'teams',
  'tournaments',
  'videos',
  'feed',
  'highlights',
  'clubs',
]);

export function parseFaceitRoute(pathname: string): ParsedFaceitRoute {
  const cleanPath = pathname.split('?')[0].split('#')[0];

  const roomMatch = MATCHROOM_RE.exec(cleanPath);
  if (roomMatch) {
    const [, locale, game, matchId, subView] = roomMatch;
    return {
      kind: 'matchroom',
      locale: locale ? locale.toLowerCase() : null,
      game: game.toLowerCase(),
      matchId: safeDecodeURIComponent(matchId),
      nickname: null,
      subView: subView ? subView.toLowerCase() : null,
      pathname: cleanPath,
    };
  }

  const profileMatch = PROFILE_RE.exec(cleanPath);
  if (profileMatch) {
    const [, locale, nickname, section, subSection] = profileMatch;
    const lowerSection = section?.toLowerCase() ?? null;
    const lowerSub = subSection?.toLowerCase() ?? null;
    let kind: FaceitRouteKind = 'profile';
    let game: string | null = null;
    if (lowerSection === 'stats') {
      kind = 'profile_stats';
      game = lowerSub;
    } else if (lowerSection === 'matches') {
      kind = 'profile_matches';
      game = lowerSub;
    } else if (lowerSection && !KNOWN_PROFILE_TABS.has(lowerSection)) {
      kind = 'profile_stats';
      game = lowerSection;
    }
    return {
      kind,
      locale: locale ? locale.toLowerCase() : null,
      game,
      matchId: null,
      nickname: safeDecodeURIComponent(nickname),
      subView: lowerSub,
      pathname: cleanPath,
    };
  }

  const segments = cleanPath.split('/').filter(Boolean);
  let locale: string | null = null;
  let sectionIndex = 0;
  if (segments.length > 0 && isLocaleSegment(segments[0])) {
    locale = segments[0].toLowerCase();
    sectionIndex = 1;
  }

  const section = segments[sectionIndex]?.toLowerCase() ?? null;
  const subSection = segments[sectionIndex + 1]?.toLowerCase() ?? null;
  let otherGame: string | null = null;
  if (section) {
    if (section === 'cs2') {
      otherGame = 'cs2';
    } else if (NON_CS2_GAME_SLUGS.has(section) || !ALLOWED_NEUTRAL_SECTIONS.has(section)) {
      otherGame = section;
    } else if (section === 'games' && subSection && subSection !== 'cs2') {
      otherGame = subSection;
    } else if (subSection && NON_CS2_GAME_SLUGS.has(subSection)) {
      otherGame = subSection;
    }
  }

  return {
    kind: 'other',
    locale,
    game: otherGame,
    matchId: null,
    nickname: null,
    subView: subSection,
    pathname: cleanPath,
  };
}

export function isRouteAllowedForCs2(route: ParsedFaceitRoute): boolean {
  if (route.kind === 'matchroom') {
    return route.game === 'cs2';
  }
  if (route.kind === 'profile_stats' || route.kind === 'profile_matches' || route.kind === 'profile') {
    return route.game === null || route.game === 'cs2';
  }
  return route.game === null || route.game === 'cs2';
}

export function watchSpaNavigation(onRouteChange: (route: ParsedFaceitRoute) => void): () => void {
  let lastPath = window.location.pathname;
  const emitIfChanged = () => {
    const nextPath = window.location.pathname;
    if (nextPath !== lastPath) {
      lastPath = nextPath;
      onRouteChange(parseFaceitRoute(nextPath));
    }
  };

  const origPushState = history.pushState.bind(history);
  const origReplaceState = history.replaceState.bind(history);

  history.pushState = (...args: Parameters<History['pushState']>) => {
    origPushState(...args);
    emitIfChanged();
  };

  history.replaceState = (...args: Parameters<History['replaceState']>) => {
    origReplaceState(...args);
    emitIfChanged();
  };

  window.addEventListener('popstate', emitIfChanged);
  const pollTimer = window.setInterval(emitIfChanged, 500);

  return () => {
    history.pushState = origPushState;
    history.replaceState = origReplaceState;
    window.removeEventListener('popstate', emitIfChanged);
    window.clearInterval(pollTimer);
  };
}
