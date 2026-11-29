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

const MATCHROOM_RE = /^\/(?:([a-z]{2}(?:-[a-z]{2})?)\/)?([a-z0-9_-]+)\/room\/([^/?#]+)(?:\/([^/?#]+))?/i;
const PROFILE_RE = /^\/(?:([a-z]{2}(?:-[a-z]{2})?)\/)?players(?:-modal)?\/([^/?#]+)(?:\/([^/?#]+))?(?:\/([^/?#]+))?/i;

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
      matchId: decodeURIComponent(matchId),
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
      nickname: decodeURIComponent(nickname),
      subView: lowerSub,
      pathname: cleanPath,
    };
  }

  return {
    kind: 'other',
    locale: null,
    game: null,
    matchId: null,
    nickname: null,
    subView: null,
    pathname: cleanPath,
  };
}

export function isRouteAllowedForCs2(route: ParsedFaceitRoute): boolean {
  if (route.kind === 'matchroom') {
    return route.game === 'cs2';
  }
  if (route.kind === 'profile_stats' || route.kind === 'profile_matches') {
    return route.game === null || route.game === 'cs2';
  }
  return true;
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
