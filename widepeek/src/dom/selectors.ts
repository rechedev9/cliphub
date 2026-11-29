export interface FoundPlayerNode {
  nickname: string;
  anchor: HTMLElement;
  card: HTMLElement;
  embeddedInCard: boolean;
}

export interface FoundHistoryRow {
  matchId: string;
  row: HTMLElement;
}

export interface FoundVetoOption {
  label: string;
  normalizedKey: string;
  button: HTMLElement;
  container: HTMLElement;
}

export interface MatchroomHeaderAnchor {
  element: HTMLElement;
  position: 'prepend' | 'before';
}

const WIDEPEEK_OWN_ATTR = 'data-widepeek-root';

export function isInsideWidepeek(node: Node | null): boolean {
  let current: Node | null = node;
  while (current) {
    if (current instanceof HTMLElement && current.hasAttribute(WIDEPEEK_OWN_ATTR)) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}

export function findMatchroomHeaderAnchor(): MatchroomHeaderAnchor | null {
  const roster1 = document.querySelector<HTMLElement>('[name="roster1"]');
  const rosterGrid = roster1?.parentElement;
  if (rosterGrid && !isInsideWidepeek(rosterGrid)) {
    return { element: rosterGrid, position: 'before' };
  }

  const explicitCandidates = [
    document.querySelector<HTMLElement>('[data-testid="matchroom-header"]'),
    document.querySelector<HTMLElement>('[data-testid="match-overview"]'),
    document.querySelector<HTMLElement>('main header'),
    document.querySelector<HTMLElement>('main'),
  ];
  for (const el of explicitCandidates) {
    if (el && !isInsideWidepeek(el)) {
      return { element: el, position: 'prepend' };
    }
  }
  return null;
}

function findFullWidthPlayerCardContainer(
  startEl: HTMLElement,
  stopBoundary: HTMLElement | null,
): { card: HTMLElement; embeddedInCard: boolean } {
  let current: HTMLElement | null = startEl;
  let innerBorderedCard: HTMLElement | null = null;
  let outerSlot: HTMLElement | null = null;

  while (current && current !== stopBoundary && current !== document.body) {
    const style = getComputedStyle(current);
    const rect = current.getBoundingClientRect();
    const borderW = parseFloat(style.borderTopWidth || '0');
    const hasCardBox = borderW > 0 && rect.width >= 240 && rect.height >= 44 && rect.height <= 260;
    if (hasCardBox && !innerBorderedCard) {
      innerBorderedCard = current;
    }

    const parent: HTMLElement | null = current.parentElement;
    if (parent && !outerSlot) {
      const parentStyle = getComputedStyle(parent);
      if (
        rect.width >= 220 &&
        rect.height >= 40 &&
        rect.height <= 260 &&
        parentStyle.display === 'flex' &&
        parentStyle.flexDirection === 'column' &&
        parent.children.length >= 2
      ) {
        outerSlot = current;
      }
    }
    current = parent;
  }

  if (innerBorderedCard) {
    return { card: innerBorderedCard, embeddedInCard: true };
  }
  if (outerSlot) {
    return { card: outerSlot, embeddedInCard: false };
  }
  const semanticCard = startEl.closest<HTMLElement>(
    '[data-testid*="roster"], [data-testid*="player"], li, article',
  );
  if (semanticCard && semanticCard !== stopBoundary) {
    return { card: semanticCard, embeddedInCard: false };
  }
  return { card: startEl.parentElement ?? startEl, embeddedInCard: false };
}

export function findMatchroomPlayerNodes(nicknames: string[]): Map<string, FoundPlayerNode> {
  const wanted = new Map<string, string>();
  for (const nick of nicknames) {
    wanted.set(nick.toLowerCase(), nick);
  }
  const found = new Map<string, FoundPlayerNode>();

  const roster1 = document.querySelector<HTMLElement>('[name="roster1"]');
  const roster2 = document.querySelector<HTMLElement>('[name="roster2"]');
  const hasRealRosters = Boolean(roster1 || roster2);
  const searchRoots: HTMLElement[] = hasRealRosters
    ? [roster1, roster2].filter((el): el is HTMLElement => Boolean(el))
    : [document.querySelector<HTMLElement>('main') ?? document.body];

  for (const root of searchRoots) {
    const links = root.querySelectorAll<HTMLAnchorElement>(
      'a[href*="/players/"], a[href*="/players-modal/"]',
    );
    for (const link of links) {
      if (isInsideWidepeek(link)) {
        continue;
      }
      const hrefMatch = /\/players(?:-modal)?\/([^/?#]+)/i.exec(link.getAttribute('href') ?? '');
      const hrefNick = hrefMatch ? decodeURIComponent(hrefMatch[1]).toLowerCase() : '';
      const textNick = (link.textContent ?? '').trim().toLowerCase();
      const matched = wanted.get(hrefNick) ?? wanted.get(textNick);
      if (!matched || found.has(matched.toLowerCase())) {
        continue;
      }
      const resolved = findFullWidthPlayerCardContainer(link, root);
      found.set(matched.toLowerCase(), {
        nickname: matched,
        anchor: link,
        card: resolved.card,
        embeddedInCard: resolved.embeddedInCard,
      });
    }

    if (found.size < wanted.size) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let current: Node | null = walker.nextNode();
      while (current && found.size < wanted.size) {
        const parent = current.parentElement;
        if (parent && !isInsideWidepeek(parent)) {
          const text = (current.textContent ?? '').trim().toLowerCase();
          const matched = wanted.get(text);
          if (matched && !found.has(matched.toLowerCase())) {
            const resolved = findFullWidthPlayerCardContainer(parent, root);
            found.set(matched.toLowerCase(), {
              nickname: matched,
              anchor: parent,
              card: resolved.card,
              embeddedInCard: resolved.embeddedInCard,
            });
          }
        }
        current = walker.nextNode();
      }
    }
  }

  return found;
}

export function findMatchHistoryRows(): FoundHistoryRow[] {
  const seen = new Set<string>();
  const rows: FoundHistoryRow[] = [];
  const links = document.querySelectorAll<HTMLAnchorElement>('a[href*="/cs2/room/"]');
  for (const link of links) {
    if (isInsideWidepeek(link)) {
      continue;
    }
    const match = /\/cs2\/room\/([^/?#]+)/i.exec(link.getAttribute('href') ?? '');
    if (!match) {
      continue;
    }
    const matchId = decodeURIComponent(match[1]);
    if (seen.has(matchId)) {
      continue;
    }
    const linkDisplay = getComputedStyle(link).display;
    const row =
      linkDisplay === 'table-row'
        ? link
        : link.closest<HTMLElement>('tr, [role="row"], [data-testid*="match-history"], li') ??
          link.parentElement ??
          link;
    seen.add(matchId);
    rows.push({ matchId, row });
  }
  return rows;
}

export function findProfileHeaderMount(): { element: HTMLElement; position: 'prepend' | 'append' | 'before' } | null {
  const explicit = [
    document.querySelector<HTMLElement>('[data-testid="player-profile-header"]'),
    document.querySelector<HTMLElement>('[data-testid="profile-header"]'),
    document.querySelector<HTMLElement>('main header'),
  ];
  for (const el of explicit) {
    if (el && !isInsideWidepeek(el)) {
      return { element: el, position: 'append' };
    }
  }

  const firstRoomLink = document.querySelector<HTMLAnchorElement>('a[href*="/cs2/room/"]');
  if (firstRoomLink && !isInsideWidepeek(firstRoomLink)) {
    let cur: HTMLElement | null = firstRoomLink.parentElement;
    let innerCs2Section: HTMLElement | null = null;
    while (cur && cur !== document.body) {
      const rect = cur.getBoundingClientRect();
      if (rect.width >= 700 && rect.width <= 1250 && getComputedStyle(cur).display === 'flex') {
        const hasSeasonCard = /\bSeason\s+\d+\b|\bTemporada\s+\d+\b|\bRecent performance\b/i.test(
          cur.textContent ?? '',
        );
        const hasTopNav = /\bFRIENDS\b.*\bGUESTBOOK\b|\bAMIGOS\b.*\bLIBRO DE VISITAS\b/i.test(
          cur.textContent ?? '',
        );
        if (hasSeasonCard && !hasTopNav) {
          innerCs2Section = cur;
          break;
        }
        if (!innerCs2Section) {
          innerCs2Section = cur;
        }
      }
      cur = cur.parentElement;
    }
    if (innerCs2Section) {
      return { element: innerCs2Section, position: 'prepend' };
    }
  }

  const mainEl = document.querySelector<HTMLElement>('main');
  if (mainEl && !isInsideWidepeek(mainEl)) {
    return { element: mainEl, position: 'prepend' };
  }
  return null;
}

export function findSidebarMount(): HTMLElement | null {
  const explicit = document.querySelector<HTMLElement>('[data-testid="right-sidebar"]');
  if (explicit && !isInsideWidepeek(explicit)) {
    return explicit;
  }
  const asides = document.querySelectorAll<HTMLElement>('aside');
  for (const aside of asides) {
    if (isInsideWidepeek(aside)) {
      continue;
    }
    const rect = aside.getBoundingClientRect();
    if (rect.width >= 200 && rect.height >= 200) {
      return aside;
    }
  }
  return null;
}

export function findPartyInviteCandidates(): Array<{ nickname: string; container: HTMLElement }> {
  const results: Array<{ nickname: string; container: HTMLElement }> = [];
  const seen = new Set<HTMLElement>();
  const selectors = [
    '[data-testid*="party-invite"]',
    '[data-testid*="invite-player"]',
    '[data-testid*="friend-item"]',
    '[role="dialog"] li',
  ];
  const nodes = document.querySelectorAll<HTMLElement>(selectors.join(','));
  for (const node of nodes) {
    if (isInsideWidepeek(node) || seen.has(node)) {
      continue;
    }
    const link = node.querySelector<HTMLAnchorElement>('a[href*="/players/"], a[href*="/players-modal/"]');
    const nickFromHref = link
      ? /\/players(?:-modal)?\/([^/?#]+)/i.exec(link.getAttribute('href') ?? '')?.[1]
      : undefined;
    const nickFromAttr = node.getAttribute('data-nickname') ?? node.getAttribute('data-player-nickname');
    const nickname = nickFromHref ? decodeURIComponent(nickFromHref) : (nickFromAttr ?? '').trim();
    if (nickname) {
      seen.add(node);
      results.push({ nickname, container: node });
    }
  }
  return results;
}

export function findReadyUpButton(): HTMLButtonElement | null {
  const buttons = document.querySelectorAll<HTMLButtonElement>('button');
  for (const btn of buttons) {
    if (isInsideWidepeek(btn) || btn.disabled) {
      continue;
    }
    const text = (btn.textContent ?? '').trim().toLowerCase();
    const testId = (btn.getAttribute('data-testid') ?? '').toLowerCase();
    const inDialog = Boolean(btn.closest('[role="dialog"], [data-testid*="match-ready"], [data-testid*="queue"]'));
    if (
      testId.includes('accept-match') ||
      testId.includes('ready-up') ||
      (inDialog && (text === 'accept' || text === 'ready' || text === 'accept match' || text === 'aceptar'))
    ) {
      return btn;
    }
  }
  return null;
}

export function findPartyInviteAcceptButton(): HTMLButtonElement | null {
  const buttons = document.querySelectorAll<HTMLButtonElement>('button');
  for (const btn of buttons) {
    if (isInsideWidepeek(btn) || btn.disabled) {
      continue;
    }
    const text = (btn.textContent ?? '').trim().toLowerCase();
    const testId = (btn.getAttribute('data-testid') ?? '').toLowerCase();
    const containerText = (btn.closest('[role="dialog"], [data-testid*="invite"], [data-testid*="party"]')?.textContent ?? '').toLowerCase();
    if (
      testId.includes('accept-party') ||
      (containerText.includes('party') && containerText.includes('invite') && (text === 'accept' || text === 'join'))
    ) {
      return btn;
    }
  }
  return null;
}

export function findServerConnectCommand(): string | null {
  const candidates = document.querySelectorAll<HTMLElement>(
    'code, pre, input[readonly], [data-testid*="connect"], [data-testid*="server-ip"], button',
  );
  const connectRe = /\bconnect\s+([a-z0-9.-]+:\d{2,5}(?:\s*;\s*password\s+\S+)?)/i;
  for (const el of candidates) {
    if (isInsideWidepeek(el)) {
      continue;
    }
    const raw = el instanceof HTMLInputElement ? el.value : (el.textContent ?? '');
    const match = connectRe.exec(raw);
    if (match) {
      return `connect ${match[1].trim()}`;
    }
  }
  return null;
}

export function findActiveVetoOptions(): FoundVetoOption[] {
  const results: FoundVetoOption[] = [];
  const vetoRoot =
    document.querySelector<HTMLElement>('[name="info"]') ??
    document.querySelector<HTMLElement>('[data-testid*="voting"], [data-testid*="veto"]') ??
    document.querySelector<HTMLElement>('main');
  if (!vetoRoot) {
    return results;
  }
  const buttons = vetoRoot.querySelectorAll<HTMLButtonElement>('button');
  for (const btn of buttons) {
    if (isInsideWidepeek(btn) || btn.disabled) {
      continue;
    }
    const btnText = (btn.textContent ?? '').trim().toLowerCase();
    const isAction =
      btnText === 'ban' ||
      btnText === 'pick' ||
      btnText === 'drop' ||
      btnText === 'vote' ||
      btnText === 'vetar';
    const testId = (btn.getAttribute('data-testid') ?? '').toLowerCase();
    if (!isAction && !testId.includes('veto') && !testId.includes('vote')) {
      continue;
    }
    const container =
      btn.closest<HTMLElement>('[data-veto-entity], [data-testid*="entity"], li, article') ??
      btn.parentElement ??
      btn;
    const explicitKey = container.getAttribute('data-veto-entity') ?? btn.getAttribute('data-veto-entity');
    const rawLabel =
      explicitKey ??
      Array.from(container.querySelectorAll<HTMLElement>('span, p, h3, h4, div'))
        .map((el) => (el.textContent ?? '').trim())
        .find((t) => t.length > 1 && t.length < 32 && !/^(ban|pick|drop|vote|vetar)$/i.test(t)) ??
      '';
    if (!rawLabel) {
      continue;
    }
    results.push({
      label: rawLabel,
      normalizedKey: rawLabel.toLowerCase().trim(),
      button: btn,
      container,
    });
  }
  return results;
}
