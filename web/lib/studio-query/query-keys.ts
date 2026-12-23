import type { FaceitRankingKind } from '../api/faceit.ts';
import type { ProMatchQuery } from '../api/pro-matches.ts';

export type VideoListFilters = {
  readonly scope?: 'all' | 'recent' | 'shorts' | 'full' | 'streams';
  readonly jobId?: string;
};

export type FaceitRankingScope = {
  readonly kind: FaceitRankingKind;
  readonly code: string;
  readonly offset: number;
  readonly limit: number;
};

export type SettingsSectionKey =
  | 'steam'
  | 'brand-kit'
  | 'voice-plugin'
  | 'voice-recordings'
  | 'desktop-app'
  | 'desktop-playback'
  | 'desktop-telemetry'
  | 'desktop-assistant'
  | 'desktop-startup'
  | 'autopilot';

export const studioQueryKeys = {
  capabilities: ['capabilities'] as const,
  activity: ['activity'] as const,
  shellActivity: ['shell-activity'] as const,
  jobs: {
    all: ['jobs'] as const,
    list: ['jobs', 'list'] as const,
    status: (jobId: string) => ['jobs', 'status', jobId] as const,
    scan: (jobId: string) => ['jobs', 'scan', jobId] as const,
    seriesList: ['jobs', 'series'] as const,
    series: (seriesId: string) => ['jobs', 'series', seriesId] as const,
  },
  status: {
    all: ['status'] as const,
    captureReadiness: ['status', 'capture-readiness'] as const,
    capturePreflight: (jobId?: string) =>
      jobId !== undefined && jobId !== ''
        ? (['status', 'capture-preflight', jobId] as const)
        : (['status', 'capture-preflight'] as const),
    job: (jobId: string) => ['status', 'job', jobId] as const,
  },
  demos: {
    all: ['demos'] as const,
    list: ['demos', 'list'] as const,
    planReady: ['demos', 'plan-ready'] as const,
    detail: (jobId: string) => ['demos', 'detail', jobId] as const,
    clips: (jobId: string) => ['demos', 'detail', jobId, 'clips'] as const,
    recapClips: (jobId: string) => ['demos', 'detail', jobId, 'recap-clips'] as const,
    deathClips: (jobId: string) => ['demos', 'detail', jobId, 'death-clips'] as const,
    faceitScoreboard: (jobId: string) => ['demos', 'detail', jobId, 'faceit-scoreboard'] as const,
    cinematicRun: (jobId: string) => ['demos', 'detail', jobId, 'cinematic-run'] as const,
    cinematicPlan: (jobId: string, options: object) => ['demos', 'detail', jobId, 'cinematic-plan', options] as const,
    fullDemoPlan: (jobId: string) => ['demos', 'detail', jobId, 'full-demo-plan'] as const,
    fullDemoCameraCandidates: (jobId: string) => ['demos', 'detail', jobId, 'full-demo-camera'] as const,
    versions: (jobId: string, variant: string) => ['demos', 'detail', jobId, 'versions', variant] as const,
    coverCandidates: (jobId: string, variant: string, name: string) =>
      ['demos', 'detail', jobId, 'cover-candidates', variant, name] as const,
  },
  videos: {
    all: ['videos'] as const,
    list: (filters?: VideoListFilters) =>
      filters === undefined ? (['videos', 'list'] as const) : (['videos', 'list', filters] as const),
    recent: ['videos', 'list', { scope: 'recent' as const }] as const,
    detail: (videoId: string) => ['videos', 'detail', videoId] as const,
    publishAssistant: (videoId: string) => ['videos', 'detail', videoId, 'publish-assistant'] as const,
    songs: ['videos', 'songs'] as const,
    presets: ['videos', 'presets'] as const,
    publications: ['videos', 'publications'] as const,
    publicationsList: (filter?: { readonly jobId?: string; readonly variant?: string }) =>
      filter === undefined
        ? (['videos', 'publications', 'list'] as const)
        : (['videos', 'publications', 'list', filter] as const),
  },
  streams: {
    all: ['streams'] as const,
    list: ['streams', 'list'] as const,
    detail: (jobId: string) => ['streams', 'detail', jobId] as const,
    editPlan: (jobId: string) => ['streams', 'detail', jobId, 'edit-plan'] as const,
    plays: (jobId: string) => ['streams', 'detail', jobId, 'plays'] as const,
    summary: (jobId: string) => ['streams', 'detail', jobId, 'summary'] as const,
    renderState: (jobId: string, variant: string) => ['streams', 'detail', jobId, 'render-state', variant] as const,
  },
  faceit: {
    all: ['faceit'] as const,
    followed: ['faceit', 'followed'] as const,
    countries: ['faceit', 'countries'] as const,
    ranking: (scope: FaceitRankingScope) => ['faceit', 'ranking', scope] as const,
    player: (nickname: string) => ['faceit', 'player', nickname] as const,
    matches: (playerId: string, limit = 20) => ['faceit', 'matches', playerId, limit] as const,
    match: (roomId: string) => ['faceit', 'match', roomId] as const,
  },
  storage: {
    all: ['storage'] as const,
    usage: ['storage', 'usage'] as const,
    files: ['storage', 'files'] as const,
    space: (captureSeconds: number, renderSeconds: number) =>
      ['storage', 'space', captureSeconds, renderSeconds] as const,
  },
  settings: {
    all: ['settings'] as const,
    section: (section: SettingsSectionKey) => ['settings', section] as const,
    steamAccount: ['settings', 'steam'] as const,
    youtubeAccount: ['settings', 'youtube'] as const,
    brandKit: ['settings', 'brand-kit'] as const,
    channelStyle: ['settings', 'channel-style'] as const,
    voicePlugin: ['settings', 'voice-plugin'] as const,
    voiceRecordings: ['settings', 'voice-recordings'] as const,
    desktopAppInfo: ['settings', 'desktop-app'] as const,
    desktopPlayback: ['settings', 'desktop-playback'] as const,
    desktopTelemetry: ['settings', 'desktop-telemetry'] as const,
    desktopAssistant: ['settings', 'desktop-assistant'] as const,
    desktopStartup: ['settings', 'desktop-startup'] as const,
    desktopDataFolder: ['settings', 'desktop-data-folder'] as const,
    autopilot: ['settings', 'autopilot'] as const,
  },
  autopilot: {
    all: ['autopilot'] as const,
    matches: ['autopilot', 'matches'] as const,
    proposedShorts: (jobId: string) => ['autopilot', 'proposed-shorts', jobId] as const,
  },
  drafts: {
    all: ['drafts'] as const,
    recent: ['drafts', 'recent'] as const,
    short: (matchId: string) => ['drafts', 'short', matchId] as const,
    fullDemo: (matchId: string) => ['drafts', 'full-demo', matchId] as const,
  },
  library: {
    all: ['library'] as const,
    list: ['library', 'list'] as const,
    teams: ['library', 'teams'] as const,
    povJobs: (jobKey: string) => ['library', 'pov-jobs', jobKey] as const,
    demo: (demoId: string) => ['library', 'demo', demoId] as const,
  },
  proMatches: {
    all: ['pro-matches'] as const,
    page: (query: ProMatchQuery) => ['pro-matches', 'page', query] as const,
  },
  tactical: {
    all: ['tactical'] as const,
    status: (jobId: string) => ['tactical', 'status', jobId] as const,
    analysis: (jobId: string) => ['tactical', 'analysis', jobId] as const,
  },
  clipmind: {
    all: ['clipmind'] as const,
    account: ['clipmind', 'account'] as const,
  },
} as const;
