import React from 'react';
import type { ParsedFaceitRoute } from '../dom/router.ts';
import {
  findMatchroomHeaderAnchor,
  findMatchroomPlayerNodes,
  findPartyInviteCandidates,
  findProfileHeaderMount,
  findSidebarMount,
} from '../dom/selectors.ts';
import { calculateTeamEloSummary } from '../faceit/elo.ts';
import { buildPlayerStackMap, detectMatchStacks } from '../faceit/stacks.ts';
import {
  computeTeamMapVetoStats,
  computeTeamRecentStats,
  summarizePlayerRecentStats,
} from '../faceit/stats.ts';
import type {
  EncounterSummary,
  FaceitMatchDetails,
  FaceitPlayerMatchStatRow,
  FaceitUserProfile,
  PlayerRecentSummary,
} from '../faceit/types.ts';
import { sendRuntimeMessage } from '../lib/messaging.ts';
import type { WidepeekSettings } from '../storage/settings.ts';
import { mountShadowWidget, type MountedShadowWidget } from '../ui/shadow-mount.tsx';
import { AutomationRunner } from './automation/automation-runner.tsx';
import { applyFocusMode } from './focus-mode/focus-mode.tsx';
import { PlayerBadgeStrip } from './matchroom/player-badge-strip.tsx';
import { TeamEloBanner } from './matchroom/team-elo-banner.tsx';
import { PartyInviteBadge } from './party/party-invite-badge.tsx';
import { clearHistoryEnhancements, enhanceMatchHistoryRows } from './profile/history-enhancer.ts';
import { LevelProgressWidget } from './profile/level-progress.tsx';
import { ProfileOverviewCard } from './profile/profile-overview-card.tsx';

export class FeatureCoordinator {
  private readonly mountedWidgets = new Map<string, MountedShadowWidget>();
  private readonly automation = new AutomationRunner();
  private readonly partyFetched = new Map<string, FaceitUserProfile | null>();
  private readonly lifetimeMatchesCache = new Map<string, number | null>();
  private readonly playerCountryCache = new Map<string, string>();
  private currentUser: FaceitUserProfile | null = null;
  private currentUserCheckedAt = 0;
  private activeMatch: FaceitMatchDetails | null = null;
  private activeMatchSummaries = new Map<string, PlayerRecentSummary>();
  private activeEncounters: Record<string, EncounterSummary> = {};
  private activeProfile: FaceitUserProfile | null = null;
  private activeProfileHistory: FaceitPlayerMatchStatRow[] = [];
  private challengerCutoffs = new Map<string, number | null>();
  private renderToken = 0;

  clearRouteWidgets(): void {
    for (const [id, widget] of this.mountedWidgets.entries()) {
      if (id !== 'widepeek-sidebar-progress') {
        widget.unmount();
        this.mountedWidgets.delete(id);
      }
    }
    clearHistoryEnhancements();
  }

  destroy(): void {
    for (const widget of this.mountedWidgets.values()) {
      widget.unmount();
    }
    this.mountedWidgets.clear();
    clearHistoryEnhancements();
    applyFocusMode(false);
    this.automation.destroy();
  }

  private async ensureCurrentUser(): Promise<FaceitUserProfile | null> {
    if (this.currentUser) {
      return this.currentUser;
    }
    if (this.currentUserCheckedAt > 0 && Date.now() - this.currentUserCheckedAt < 60_000) {
      return null;
    }
    this.currentUserCheckedAt = Date.now();
    try {
      this.currentUser = await sendRuntimeMessage({ type: 'GET_CURRENT_USER' });
    } catch {
      this.currentUser = null;
    }
    return this.currentUser;
  }

  private async ensureChallengerCutoff(region: string): Promise<number | null> {
    if (this.challengerCutoffs.has(region)) {
      return this.challengerCutoffs.get(region) ?? null;
    }
    try {
      const cutoff = await sendRuntimeMessage({ type: 'GET_CHALLENGER_CUTOFF', region });
      this.challengerCutoffs.set(region, cutoff);
      return cutoff;
    } catch {
      this.challengerCutoffs.set(region, null);
      return null;
    }
  }

  private async ensureLifetimeMatches(playerId: string): Promise<number | null> {
    if (this.lifetimeMatchesCache.has(playerId)) {
      return this.lifetimeMatchesCache.get(playerId) ?? null;
    }
    try {
      const total = await sendRuntimeMessage({ type: 'GET_PLAYER_LIFETIME_MATCHES', playerId });
      this.lifetimeMatchesCache.set(playerId, total);
      return total;
    } catch {
      this.lifetimeMatchesCache.set(playerId, null);
      return null;
    }
  }

  private async ensurePlayerCountry(playerId: string, existing: string): Promise<string> {
    if (existing) {
      return existing;
    }
    if (this.playerCountryCache.has(playerId)) {
      return this.playerCountryCache.get(playerId) ?? '';
    }
    try {
      const user = await sendRuntimeMessage({ type: 'GET_USER_BY_ID', playerId });
      const code = user?.country ?? '';
      this.playerCountryCache.set(playerId, code);
      return code;
    } catch {
      this.playerCountryCache.set(playerId, '');
      return '';
    }
  }

  async syncForRoute(
    route: ParsedFaceitRoute,
    settings: WidepeekSettings,
    onDisableFocusMode?: () => void,
  ): Promise<void> {
    if (!settings.enabled) {
      this.destroy();
      return;
    }

    const token = ++this.renderToken;
    this.automation.runGlobalChecks(settings);

    const me = await this.ensureCurrentUser();
    if (token !== this.renderToken) {
      return;
    }

    await this.syncSidebarWidget(me, settings);
    await this.syncPartyInviteDetails(settings);

    if (route.kind === 'matchroom' && route.matchId && route.game === 'cs2') {
      if (route.subView === 'scoreboard') {
        applyFocusMode(settings.features.focusMode, false, onDisableFocusMode);
        this.clearRouteWidgets();
        return;
      }
      await this.syncMatchroom(route.matchId, me, settings, token, onDisableFocusMode);
      return;
    }

    applyFocusMode(settings.features.focusMode, false, onDisableFocusMode);

    if (
      (route.kind === 'profile' || route.kind === 'profile_matches' || route.kind === 'profile_stats') &&
      route.nickname &&
      (route.game === null || route.game === 'cs2')
    ) {
      await this.syncProfile(route.nickname, settings, token);
      return;
    }

    this.clearRouteWidgets();
  }

  private async syncSidebarWidget(
    me: FaceitUserProfile | null,
    settings: WidepeekSettings,
  ): Promise<void> {
    const existing = this.mountedWidgets.get('widepeek-sidebar-progress');
    if (!settings.features.levelProgress || !me?.games.cs2) {
      existing?.unmount();
      this.mountedWidgets.delete('widepeek-sidebar-progress');
      return;
    }
    const sidebar = findSidebarMount();
    if (!sidebar) {
      return;
    }
    const cs2 = me.games.cs2;
    const cutoff = await this.ensureChallengerCutoff(cs2.region);
    let lastDelta: number | null = null;
    if (settings.features.historyEloDelta) {
      try {
        const rows = await sendRuntimeMessage({ type: 'GET_PLAYER_HISTORY', playerId: me.id, size: 5 });
        const summary = summarizePlayerRecentStats(me.id, rows, 5);
        lastDelta = summary.lastMatchEloDelta;
      } catch {
        lastDelta = null;
      }
    }

    const node = (
      <LevelProgressWidget
        elo={cs2.faceit_elo}
        region={cs2.region}
        challengerCutoff={cutoff}
        lastMatchDelta={lastDelta}
        compact
      />
    );
    if (existing && document.contains(existing.host)) {
      existing.update(node);
    } else {
      const mounted = mountShadowWidget('widepeek-sidebar-progress', sidebar, 'prepend', node);
      this.mountedWidgets.set('widepeek-sidebar-progress', mounted);
    }
  }

  private async syncPartyInviteDetails(settings: WidepeekSettings): Promise<void> {
    if (!settings.features.partyInviteDetails) {
      for (const [id, widget] of this.mountedWidgets.entries()) {
        if (id.startsWith('widepeek-party-')) {
          widget.unmount();
          this.mountedWidgets.delete(id);
        }
      }
      return;
    }
    const candidates = findPartyInviteCandidates();
    for (const candidate of candidates) {
      const widgetId = `widepeek-party-${candidate.nickname.toLowerCase()}`;
      if (this.mountedWidgets.has(widgetId) && document.contains(this.mountedWidgets.get(widgetId)!.host)) {
        continue;
      }
      let profile = this.partyFetched.get(candidate.nickname.toLowerCase());
      if (profile === undefined) {
        try {
          profile = await sendRuntimeMessage({
            type: 'GET_USER_BY_NICKNAME',
            nickname: candidate.nickname,
          });
        } catch {
          profile = null;
        }
        this.partyFetched.set(candidate.nickname.toLowerCase(), profile);
      }
      if (!profile?.games.cs2) {
        continue;
      }
      const mounted = mountShadowWidget(
        widgetId,
        candidate.container,
        'append',
        <PartyInviteBadge profile={profile} />,
      );
      this.mountedWidgets.set(widgetId, mounted);
    }
  }

  private async syncMatchroom(
    matchId: string,
    me: FaceitUserProfile | null,
    settings: WidepeekSettings,
    token: number,
    onDisableFocusMode?: () => void,
  ): Promise<void> {
    let match = this.activeMatch?.id === matchId ? this.activeMatch : null;
    if (!match) {
      try {
        match = await sendRuntimeMessage({ type: 'GET_MATCH_DETAILS', matchId });
      } catch {
        match = null;
      }
    }
    if (token !== this.renderToken) {
      return;
    }
    if (!match || match.game !== 'cs2') {
      applyFocusMode(settings.features.focusMode, false, onDisableFocusMode);
      this.clearRouteWidgets();
      return;
    }
    this.activeMatch = match;

    const isLiveMatch = match.status !== 'FINISHED' && match.status !== 'CANCELLED';
    applyFocusMode(settings.features.focusMode, isLiveMatch, onDisableFocusMode);

    const allPlayers = [...match.teams.faction1.roster, ...match.teams.faction2.roster];
    const allIds = allPlayers.map((p) => p.id);

    if (settings.features.matchroomEncounters && allIds.length > 0) {
      try {
        this.activeEncounters = await sendRuntimeMessage({
          type: 'GET_ENCOUNTERS',
          playerIds: allIds,
        });
      } catch {
        this.activeEncounters = {};
      }
    }

    const needStats =
      settings.features.matchroomPlayerStats ||
      settings.features.matchroomMapVetoStats ||
      settings.features.matchroomTeamStats ||
      settings.features.matchroomSmurfBadge;
    const needLifetime =
      settings.features.matchroomTotalMatches ||
      settings.features.matchroomTeamStats ||
      settings.features.matchroomSmurfBadge;

    if (needStats || needLifetime || settings.features.matchroomCountryFlags) {
      await Promise.all(
        allPlayers.map(async (player) => {
          if (settings.features.matchroomCountryFlags && !player.country) {
            player.country = await this.ensurePlayerCountry(player.id, player.country);
          }
          if (this.activeMatchSummaries.has(player.id)) {
            return;
          }
          const emptyRows: FaceitPlayerMatchStatRow[] = [];
          const [rows, totalMatches] = await Promise.all([
            needStats
              ? sendRuntimeMessage({ type: 'GET_PLAYER_HISTORY', playerId: player.id, size: 30 }).catch(
                  () => emptyRows,
                )
              : Promise.resolve(emptyRows),
            needLifetime ? this.ensureLifetimeMatches(player.id) : Promise.resolve(null),
          ]);
          this.activeMatchSummaries.set(
            player.id,
            summarizePlayerRecentStats(player.id, rows, 30, {
              totalMatches,
              elo: player.elo,
              only5v5: true,
            }),
          );
        }),
      );
    }

    if (token !== this.renderToken) {
      return;
    }

    let userFaction: 'faction1' | 'faction2' | null = null;
    if (me) {
      if (match.teams.faction1.roster.some((p) => p.id === me.id)) {
        userFaction = 'faction1';
      } else if (match.teams.faction2.roster.some((p) => p.id === me.id)) {
        userFaction = 'faction2';
      }
    }

    const headerAnchor = findMatchroomHeaderAnchor();
    if (headerAnchor) {
      const mapEntities = match.voting?.map?.entities ?? [];
      const f1Summaries = match.teams.faction1.roster
        .map((p) => this.activeMatchSummaries.get(p.id))
        .filter((s): s is PlayerRecentSummary => Boolean(s));
      const f2Summaries = match.teams.faction2.roster
        .map((p) => this.activeMatchSummaries.get(p.id))
        .filter((s): s is PlayerRecentSummary => Boolean(s));
      const mapNames = mapEntities.map((e) => e.class_name || e.guid || e.name);
      const vetoStats =
        settings.features.matchroomMapVetoStats && mapNames.length > 0
          ? computeTeamMapVetoStats(f1Summaries, f2Summaries, mapNames, userFaction)
          : [];
      const eloSummary = settings.features.matchroomTeamElo
        ? calculateTeamEloSummary(match.teams.faction1.roster, match.teams.faction2.roster)
        : null;
      const faction1Stats = settings.features.matchroomTeamStats
        ? computeTeamRecentStats(match.teams.faction1.roster, this.activeMatchSummaries)
        : null;
      const faction2Stats = settings.features.matchroomTeamStats
        ? computeTeamRecentStats(match.teams.faction2.roster, this.activeMatchSummaries)
        : null;
      const defaultVetoExpanded =
        !match.voting?.map?.pick?.length && match.status === 'VOTING';

      const roster1El = document.querySelector<HTMLElement>('[name="roster1"]');
      const roster2El = document.querySelector<HTMLElement>('[name="roster2"]');
      const rosterSpanWidth =
        roster1El && roster2El
          ? Math.round(roster2El.getBoundingClientRect().right - roster1El.getBoundingClientRect().left)
          : null;
      const bannerMaxWidth = rosterSpanWidth && rosterSpanWidth >= 700 ? rosterSpanWidth : undefined;

      if (eloSummary || faction1Stats || vetoStats.length > 0) {
        const bannerNode = (
          <TeamEloBanner
            key={`${match.id}-${defaultVetoExpanded ? 'voting' : 'done'}`}
            match={match}
            eloSummary={eloSummary}
            faction1Stats={faction1Stats}
            faction2Stats={faction2Stats}
            vetoStats={vetoStats}
            showTeamElo={settings.features.matchroomTeamElo}
            showTeamStats={settings.features.matchroomTeamStats}
            showMapVeto={settings.features.matchroomMapVetoStats}
            defaultVetoExpanded={defaultVetoExpanded}
            maxWidth={bannerMaxWidth}
          />
        );
        const existing = this.mountedWidgets.get('widepeek-team-elo');
        if (existing && document.contains(existing.host)) {
          existing.update(bannerNode);
        } else {
          this.mountedWidgets.set(
            'widepeek-team-elo',
            mountShadowWidget(
              'widepeek-team-elo',
              headerAnchor.element,
              headerAnchor.position,
              bannerNode,
            ),
          );
        }
      } else {
        this.mountedWidgets.get('widepeek-team-elo')?.unmount();
        this.mountedWidgets.delete('widepeek-team-elo');
      }
      this.mountedWidgets.get('widepeek-map-veto')?.unmount();
      this.mountedWidgets.delete('widepeek-map-veto');
    }

    const stacks = detectMatchStacks(match.teams.faction1.roster, match.teams.faction2.roster);
    const stackMap = buildPlayerStackMap(stacks);
    const pickedMap = match.voting?.map?.pick?.[0] ?? null;
    const foundNodes = findMatchroomPlayerNodes(allPlayers.map((p) => p.nickname));

    for (const player of allPlayers) {
      const domNode = foundNodes.get(player.nickname.toLowerCase());
      const widgetId = `widepeek-player-${player.id}`;
      if (!domNode) {
        continue;
      }
      const badgeNode = (
        <PlayerBadgeStrip
          player={player}
          summary={this.activeMatchSummaries.get(player.id) ?? null}
          pickedMap={pickedMap}
          stack={stackMap.get(player.id) ?? null}
          encounter={this.activeEncounters[player.id] ?? null}
          showStats={settings.features.matchroomPlayerStats}
          showCountryFlags={settings.features.matchroomCountryFlags}
          showTotalMatches={settings.features.matchroomTotalMatches}
          showSmurfBadge={settings.features.matchroomSmurfBadge}
          showStacks={settings.features.matchroomStacks}
          showEncounters={settings.features.matchroomEncounters}
          showSteamLink={settings.features.matchroomSteamLinks}
          embedded={domNode.embeddedInCard}
        />
      );
      const existing = this.mountedWidgets.get(widgetId);
      if (existing && document.contains(existing.host)) {
        existing.update(badgeNode);
      } else {
        const cardStyle = getComputedStyle(domNode.card);
        if (domNode.embeddedInCard) {
          domNode.card.style.height = 'auto';
          domNode.card.style.overflow = 'visible';
        }
        if (cardStyle.display === 'flex' && cardStyle.flexDirection === 'row') {
          if (domNode.card.children.length === 1) {
            domNode.card.style.flexDirection = 'column';
            domNode.card.style.alignItems = 'stretch';
          } else {
            domNode.card.style.flexWrap = 'wrap';
          }
        }
        this.mountedWidgets.set(
          widgetId,
          mountShadowWidget(widgetId, domNode.card, 'append', badgeNode),
        );
      }
    }

    this.automation.runMatchroomChecks(settings, match, me?.id ?? null);
  }

  private async syncProfile(
    nickname: string,
    settings: WidepeekSettings,
    token: number,
  ): Promise<void> {
    let profile =
      this.activeProfile?.nickname.toLowerCase() === nickname.toLowerCase()
        ? this.activeProfile
        : null;
    if (!profile) {
      try {
        profile = await sendRuntimeMessage({ type: 'GET_USER_BY_NICKNAME', nickname });
      } catch {
        profile = null;
      }
    }
    if (token !== this.renderToken) {
      return;
    }
    if (!profile?.games.cs2) {
      this.clearRouteWidgets();
      return;
    }
    this.activeProfile = profile;

    try {
      this.activeProfileHistory = await sendRuntimeMessage({
        type: 'GET_PLAYER_HISTORY',
        playerId: profile.id,
        size: 50,
      });
    } catch {
      this.activeProfileHistory = [];
    }
    if (token !== this.renderToken) {
      return;
    }

    const cs2 = profile.games.cs2;
    const summary = summarizePlayerRecentStats(profile.id, this.activeProfileHistory, 30, {
      only5v5: true,
    });
    const cutoff = await this.ensureChallengerCutoff(cs2.region);
    if (token !== this.renderToken) {
      return;
    }

    const headerMount = findProfileHeaderMount();
    if (headerMount) {
      const showCard =
        settings.features.levelProgress ||
        (settings.features.profileExtendedStats && summary.matchesCount > 0);
      if (showCard) {
        const overviewNode = (
          <ProfileOverviewCard
            elo={cs2.faceit_elo}
            region={cs2.region}
            challengerCutoff={cutoff}
            lastMatchDelta={settings.features.historyEloDelta ? summary.lastMatchEloDelta : null}
            summary={summary}
            showLevelProgress={settings.features.levelProgress}
            showExtendedStats={settings.features.profileExtendedStats}
          />
        );
        const existing = this.mountedWidgets.get('widepeek-profile-progress');
        if (existing && document.contains(existing.host)) {
          existing.update(overviewNode);
        } else {
          this.mountedWidgets.set(
            'widepeek-profile-progress',
            mountShadowWidget(
              'widepeek-profile-progress',
              headerMount.element,
              headerMount.position,
              overviewNode,
            ),
          );
        }
      } else {
        this.mountedWidgets.get('widepeek-profile-progress')?.unmount();
        this.mountedWidgets.delete('widepeek-profile-progress');
      }
      this.mountedWidgets.get('widepeek-profile-stats')?.unmount();
      this.mountedWidgets.delete('widepeek-profile-stats');
    }

    enhanceMatchHistoryRows(this.activeProfileHistory, {
      showEloDelta: settings.features.historyEloDelta,
      highlightLast30: settings.features.historyLast30Highlight,
      showActionButtons: settings.features.historyActionButtons,
    });
  }
}
