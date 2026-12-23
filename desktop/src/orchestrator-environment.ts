export interface OrchestratorEnvironmentOptions {
  dataDir: string;
  httpAddress: string;
  /** The web server's origin: CS2's game state config and the TeamSpeak plugin reach Studio there. */
  webOrigin: string;
  musicDir: string;
  recorderPath: string;
  overlayRendererPath?: string;
  overlayRendererApp?: string;
  securityEnvironment: object;
  toolEnvironment: object;
  /** User-supplied Steam credentials; absent when none are set. */
  steamEnvironment?: object;
  studioVersion?: string;
  jobHolder?: { pid: number; memberPids: (number | undefined)[] };
}

/** Bundled orchestrator env. Recorder path wins over a stale developer override. */
export function createOrchestratorEnvironment(
  options: OrchestratorEnvironmentOptions,
): NodeJS.ProcessEnv {
  return {
    ZV_DATABASE_URL: 'sqlite',
    ZV_DATA_DIR: options.dataDir,
    ZV_HTTP_ADDR: options.httpAddress,
    ZV_WEB_ORIGIN: options.webOrigin,
    ZV_MUSIC_DIR: options.musicDir,
    GOLANG_PROTOBUF_REGISTRATION_CONFLICT: 'ignore',
    ...options.securityEnvironment,
    ...options.toolEnvironment,
    // Credentials before the recorder pin: only the user can supply them.
    ...(options.steamEnvironment ?? {}),
    ZV_RECORDER_PATH: options.recorderPath,
    ...(options.overlayRendererPath ? { ZV_OVERLAY_RENDERER_PATH: options.overlayRendererPath } : {}),
    ...(options.overlayRendererApp ? { ZV_OVERLAY_RENDERER_APP: options.overlayRendererApp } : {}),
    ...(options.studioVersion ? { ZV_STUDIO_VERSION: options.studioVersion } : {}),
    ...(options.jobHolder ? {
      ZV_JOB_HOLDER_PID: String(options.jobHolder.pid),
      ZV_JOB_MEMBER_PIDS: options.jobHolder.memberPids.filter((pid) => pid !== undefined).join(','),
    } : {}),
  };
}
