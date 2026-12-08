/** Same-origin /api/demos/* addressing. No token travels to the browser. */

/** Local proxy transport; headers stay empty so no auth crosses the boundary. */
export type DataPlane = {
  headers: Record<string, string>;
  scanUrl: string;
  /** Multipart field name for the .dem upload. */
  scanField: 'demo';
  /** Multipart field name for the optional bulk-series id carried on a scan. */
  scanSeriesField: 'series_id';
  /** Reads the job id out of a scan response. */
  scanJobId(body: unknown): string;
  jobStatusUrl(jobId: string): string;
  /** One request for every active reel's job status + render state. */
  batchStatusUrl(items: ReadonlyArray<{ jobId: string; variant: string }>): string;
  /** DELETE target for removing a demo job (match) and its server-side artifacts. */
  jobDeleteUrl(jobId: string): string;
  /** DELETE target for freeing a job's Full Demo round captures. */
  jobCapturesUrl(jobId: string): string;
  jobCancelUrl(jobId: string): string;
  /** Disk use of every job folder (Ajustes, Almacenamiento). */
  storageUrl: string;
  /** Almacenamiento: PC demos and Studio videos, and the actions on one file. */
  storageFilesUrl: string;
  storageFileActionUrl(action: 'scan' | 'delete' | 'reveal'): string;
  rosterUrl(jobId: string): string;
  /** The recent-jobs listing that Partidas rediscovers uploads/series from. */
  jobsUrl: string;
  seriesUrl(seriesId: string): string;
  parseUrl(jobId: string): string;
  /** Parse request body; teammates make it a multi-POV parse anchored on steamId. */
  parseBody(steamId: string, teammates?: readonly string[]): Record<string, string | string[]>;
  planUrl(jobId: string): string;
  recapPlanUrl(jobId: string): string;
  /** One clip per death of the job's player (death reel). */
  deathsUrl(jobId: string): string;
  /** Scored plays of the job (internal/moments), merged into the plan's plays. */
  momentsUrl(jobId: string): string;
  recordUrl(jobId: string): string;
  /** Atomically reuse/record the required capture and chain its render. */
  generateUrl(jobId: string): string;
  renderUrl(jobId: string, variant: string): string;
  videoUrl(jobId: string, variant: string, name: string): string;
  publishAssistantUrl(jobId: string, variant: string, name: string, days?: number): string;
  coverUrl(jobId: string, variant: string, name: string): string;
  thumbnailUrl(jobId: string, variant: string, name: string): string;
  coverCandidatesUrl(jobId: string, variant: string, name: string): string;
  coverCandidatePreviewUrl(jobId: string, variant: string, name: string, index: number): string;
  selectCoverUrl(jobId: string, variant: string): string;
  capabilitiesUrl: string;
  /** Shorts an older Studio downloaded from the retired ClipHub cloud. */
  importedVideosUrl: string;
  importedVideoUrl(id: string, name: string): string;
};

function str(body: unknown, key: string): string {
  const v = (body as Record<string, unknown> | null)?.[key];
  return typeof v === 'string' ? v : '';
}

/** Same-origin /api/demos/* paths used by RealApiClient. */
export function dataPlane(): DataPlane {
  return {
    headers: {},
    scanUrl: '/api/demos/scan',
    scanField: 'demo',
    scanSeriesField: 'series_id',
    scanJobId: (body) => str(body, 'jobId'),
    jobStatusUrl: (jobId) => `/api/demos/${jobId}/status`,
    batchStatusUrl: (items) =>
      `/api/demos/batch-status?items=${encodeURIComponent(items.map((item) => `${item.jobId}:${item.variant}`).join(','))}`,
    jobDeleteUrl: (jobId) => `/api/demos/${jobId}`,
    jobCapturesUrl: (jobId) => `/api/demos/${jobId}/captures`,
    jobCancelUrl: (jobId) => `/api/demos/${jobId}/cancel`,
    storageUrl: '/api/demos/storage',
    storageFilesUrl: '/api/demos/storage/files',
    storageFileActionUrl: (action) => `/api/demos/storage/files/${action}`,
    rosterUrl: (jobId) => `/api/demos/${jobId}/roster`,
    jobsUrl: '/api/demos/jobs',
    seriesUrl: (seriesId) => `/api/demos/series/${seriesId}`,
    parseUrl: (jobId) => `/api/demos/${jobId}/parse`,
    parseBody: (steamId, teammates = []): Record<string, string | string[]> => (teammates.length > 0 ? { steamIds: [steamId, ...teammates] } : { steamId }),
    planUrl: (jobId) => `/api/demos/${jobId}/plan`,
    recapPlanUrl: (jobId) => `/api/demos/${jobId}/recap-plan`,
    deathsUrl: (jobId) => `/api/demos/${jobId}/deaths`,
    momentsUrl: (jobId) => `/api/demos/${jobId}/moments`,
    recordUrl: (jobId) => `/api/demos/${jobId}/record`,
    generateUrl: (jobId) => `/api/demos/${jobId}/generate`,
    renderUrl: (jobId, variant) => `/api/demos/${jobId}/renders/${variant}`,
    videoUrl: (jobId, variant, name) => `/api/demos/${jobId}/renders/${variant}/videos/${name}`,
    publishAssistantUrl: (jobId, variant, name, days = 7) =>
      `/api/demos/${jobId}/renders/${variant}/videos/${name}/publish-assistant?days=${days}`,
    coverUrl: (jobId, variant, name) => `/api/demos/${jobId}/renders/${variant}/covers/${name}`,
    thumbnailUrl: (jobId, variant, name) => `/api/demos/${jobId}/renders/${variant}/covers/${name}/thumbnail`,
    coverCandidatesUrl: (jobId, variant, name) => `/api/demos/${jobId}/renders/${variant}/covers/${name}/candidates`,
    coverCandidatePreviewUrl: (jobId, variant, name, index) => `/api/demos/${jobId}/renders/${variant}/covers/${name}/candidates/${index}`,
    selectCoverUrl: (jobId, variant) => `/api/demos/${jobId}/renders/${variant}/covers/select`,
    capabilitiesUrl: '/api/capabilities',
    importedVideosUrl: '/api/imported-videos',
    importedVideoUrl: (id, name) => `/api/imported-videos/${encodeURIComponent(id)}/${encodeURIComponent(name)}`,
  };
}
