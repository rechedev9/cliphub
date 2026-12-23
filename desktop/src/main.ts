import { app, BrowserWindow, clipboard, dialog, ipcMain, shell, session, type IpcMainInvokeEvent, type Event as ElectronEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { bootCopy, readLanguage, saveLanguage } from './language';
import { escapeHtml } from './escaping';
import { BOOT_SURFACE, bootErrorScreenHtml } from './boot-error-screen';
import { createOrphanBootActions } from './orphan-orchestrators';
import { StreamDownloads } from './stream-downloads';
import { guardStudioClose } from './studio-close';
import { closePrompt, readOrchestratorWork, WORK_UNREADABLE } from './studio-work';
import {
  createBootSecurityCapabilities,
  installProxyCapabilityCookie,
  orchestratorSecurityEnvironment,
  webSecurityEnvironment,
} from './boot-security';
import {
  isAbortedNavigation,
  isSuccessfulInternalReplacement,
  isSupersededInternalNavigation,
  type SuccessfulNavigationEvidence,
} from './boot-navigation';
import { loadWindowState, saveWindowBounds } from './window-bounds';
import { lastLines } from './log-tail';
import {
  nextAgentAccess,
  readAgentAccess,
  removeAgentSession,
  setAgentAccess,
  writeAgentSession,
  type AgentSessionTarget,
} from './agent-session';
import { syncStableMcp } from './stable-mcp';
import { createOrchestratorEnvironment } from './orchestrator-environment';
import { runCaptureFix, SAVED_CS2_FILE, savedCS2Environment } from './capture-fix';
import { openTeamSpeakPlugin, TEAMSPEAK_PLUGIN_FILE } from './teamspeak-plugin';
import { steamEnvironment } from './steam-environment';
import { provisionRuntimeTools, RUNTIME_TOOL_LABELS } from './runtime-tools';
import { PINNED_HLAE_TOOL } from './hlae-tool';
import { fetchLatestHLAERelease } from './hlae-latest';
import { ProcessSession, type LaunchedProcess } from './process-session';
import { reportBlockedRetry } from './boot-retry';
import { createBootFailures } from './boot-failures';
import { waitForDesktopServices } from './service-health';
import { provisionMusicLibrary } from './music-library';
import { allocateStableServicePorts } from './stable-ports';
import { openReleaseNotesSeen } from './release-notes-seen';
import { requestCanonicalSingleInstanceLock } from './user-data-lock';
import {
  isTrustedSettingsSender,
  parseStudioSettingsRequest,
  STUDIO_SETTINGS_CHANNEL,
} from './studio-settings-ipc';
import { parseClipboardWriteRequest, STUDIO_CLIPBOARD_CHANNEL } from './clipboard-ipc';
import { registerReportPdfIPC } from './report-pdf-window';
import { registerReplayGifIPC } from './replay-gif-window';
import { denyPopups, registerMatchModeIPC } from './match-mode-window';
import { ipcRouter, watchOpenRequests } from './studio-raise';
import { createDeepLinkCoordinator } from './deep-link';
import { AppUpdateController, createDefaultAppUpdateHost, spawnVerifiedInstaller } from './app-update';
import { installLockFiles, installerCopyingFiles } from './update-install-guard';
import {
  APP_UPDATE_CHANNEL,
  APP_UPDATE_STATUS_CHANNEL,
  parseAppUpdateRequest,
} from './app-update-ipc';
import { TelemetrySettingsStore } from './telemetry-settings';
import { TelemetryClient, type TelemetryReleaseConfig } from './telemetry-client';
import { TelemetryJournal } from './telemetry-journal';
import { DiagnosticLogClient } from './diagnostic-log-client';
import { PACKAGED_TELEMETRY_CONFIG } from './telemetry-release';
import {
  handleTelemetrySettingsAction,
  recordRendererTelemetryEvent,
  STUDIO_TELEMETRY_EVENT_CHANNEL,
} from './telemetry-ipc';
import { readPlaybackInfo, type PlaybackInfoCache } from './playback-diagnostics';
import { isAllowedStudioPermission } from './studio-permission-policy';
import { PRODUCT_NAME } from './product-name';
import { handleStartupSettingsAction } from './startup-settings';
import { createAutopilotDesktopRuntime, type AutopilotDesktopRuntime } from './autopilot-desktop';
import { createDataFolderDesktop } from './data-folder-desktop';
import { checkDataFolder, dataFolderPaths, originalLibrary } from './data-folder';

delete process.env.XAI_API_KEY;

// Probing hardware encoders loads AMD's amdihk64.dll, which kills the sandboxed GPU process
// when the exe path passes 186 chars. Studio never encodes video in Chromium.
app.commandLine.appendSwitch('disable-accelerated-video-encode');

// Electron documents GPU feature status as usable only after this event.
let gpuInformationReady = false;
let playbackInfoCache: PlaybackInfoCache | null = null;
app.on('gpu-info-update', () => {
  gpuInformationReady = true;
  playbackInfoCache = null;
});

// Every loopback bind and health check uses this host.
const LOOPBACK_HOST = '127.0.0.1';

if (installerCopyingFiles(installLockFiles(app.isPackaged, process.execPath))) process.exit(0);
// Packaged lock is under canonical appData; dev/e2e stays profile-scoped.
const ownsElectronInstance = requestCanonicalSingleInstanceLock(app);
if (!ownsElectronInstance) {
  app.quit();
  process.exit(0);
}

// Compiled to dist/main.js; bundled files still live one level up.
const appRoot = path.join(__dirname, '..');

/** Packaged: process.resourcesPath. Dev: ./build-resources after assemble. */
function resourcePath(...parts: string[]): string {
  const base = app.isPackaged ? process.resourcesPath : path.join(appRoot, 'build-resources');
  return path.join(base, ...parts);
}

// Spawn the orchestrator directly: killing `zv serve` would orphan the real server.
const orchestratorExe = resourcePath('bin', process.platform === 'win32' ? 'zv-orchestrator.exe' : 'zv-orchestrator');
const recorderExe = resourcePath('bin', process.platform === 'win32' ? 'zv-recorder.exe' : 'zv-recorder');
// Packaged builds bundle zv-mcp next to the other binaries; from source it is the repo's bin/.
const mcpExe = app.isPackaged
  ? resourcePath('bin', process.platform === 'win32' ? 'zv-mcp.exe' : 'zv-mcp')
  : path.join(appRoot, '..', 'bin', process.platform === 'win32' ? 'zv-mcp.exe' : 'zv-mcp');
// Assistants launch this copy under userData, so a running zv-mcp never locks the install folder.
const stableMcpExe = path.join(app.getPath('userData'), 'mcp', path.basename(mcpExe));
const nextServer = resourcePath('web', 'server.js');
const dataDir = path.join(app.getPath('userData'), 'data');
const musicDir = path.join(dataDir, 'music');

const languageFile = path.join(app.getPath('userData'), 'language.txt');
const savedCS2File = path.join(app.getPath('userData'), SAVED_CS2_FILE);
let restartRequested = false;
const language = readLanguage(languageFile);
const copy = bootCopy[language];
// Packaged stdout is invisible; the error screen shows the tail of this log.
const logFile = path.join(app.getPath('userData'), 'studio.log');
let logStream: fs.WriteStream | null = null;
let diagnosticLogs: DiagnosticLogClient | null = null;
function logLine(text: string): void {
  process.stdout.write(text);
  try {
    if (!logStream) {
      // Keep one previous log so a crash on the last boot is still reportable.
      try {
        fs.renameSync(logFile, `${logFile}.1`);
      } catch {
        // First launch or rename failed; this run's log is still written below.
      }
      logStream = fs.createWriteStream(logFile, { flags: 'w' });
    }
    logStream.write(text);
  } catch {
    // Logging must never break the app; stdout still has the line in dev.
  }
  diagnosticLogs?.recordText(text);
}

function packagedTelemetryConfig(): TelemetryReleaseConfig | null {
  if (!app.isPackaged
    || !PACKAGED_TELEMETRY_CONFIG.endpoint.startsWith('https://')
    || PACKAGED_TELEMETRY_CONFIG.ingestKey.length < 24) return null;
  return PACKAGED_TELEMETRY_CONFIG;
}

const telemetrySettings = new TelemetrySettingsStore(path.join(app.getPath('userData'), 'telemetry.json'));
const diagnosticSessionID = randomUUID();
diagnosticLogs = new DiagnosticLogClient({
  directory: path.join(app.getPath('userData'), 'diagnostic-logs'),
  settings: telemetrySettings, config: packagedTelemetryConfig(), release: app.getVersion(),
  sessionID: diagnosticSessionID, localLog: logLine,
});
const telemetryClient = new TelemetryClient({
  settings: telemetrySettings,
  queuePath: path.join(app.getPath('userData'), 'telemetry-queue.json'),
  release: app.getVersion(),
  config: packagedTelemetryConfig(),
  log: logLine,
  sessionID: diagnosticSessionID,
  captureError: (input) => diagnosticLogs?.record({
    source: input.component === 'electron' ? 'studio' : input.component,
    event: input.name, level: 'error', message: input.message ?? `${input.stage}: ${input.class}`,
    jobID: input.jobID, operation: input.class, occurredAt: input.occurredAt,
  }),
});
const telemetryJournal = new TelemetryJournal({
  client: telemetryClient,
  errorJournalPath: path.join(dataDir, 'obs', 'journal.jsonl'),
  spanJournalPath: path.join(dataDir, 'obs', 'spans.jsonl'),
  funnelJournalPath: path.join(dataDir, 'obs', 'funnel.jsonl'),
  cursorPath: path.join(app.getPath('userData'), 'telemetry-cursors.json'),
  log: logLine,
});

process.on('uncaughtExceptionMonitor', (error) => {
  telemetryClient.recordError({
    component: 'electron',
    name: 'process.uncaught_exception',
    stage: 'runtime',
    class: 'uncaught_exception',
    message: error,
  });
});
process.on('unhandledRejection', (reason) => {
  logLine(`[runtime] unhandled rejection: ${String(reason)}\n`);
  telemetryClient.recordError({
    component: 'electron',
    name: 'process.unhandled_rejection',
    stage: 'runtime',
    class: 'unhandled_rejection',
    message: reason,
  });
});

const portsFile = path.join(app.getPath('userData'), 'ports.json');
const releaseNotes = openReleaseNotesSeen(path.join(app.getPath('userData'), 'release-notes.txt'), app.getVersion(), fs.existsSync(portsFile));
const agentSessionFile = path.join(app.getPath('userData'), 'agent-session.json');
const agentAccessFile = path.join(app.getPath('userData'), 'agent-access.json');
const bootFailures = createBootFailures({
  issuesFile: path.join(app.getPath('userData'), 'boot-issues.json'),
  logLine,
  recordError: (input) => telemetryClient.recordError(input),
});

/** Last lines of studio.log, HTML-escaped for the error screen. */
function logTail(maxLines = 40): string {
  try {
    return escapeHtml(lastLines(fs.readFileSync(logFile, 'utf8'), maxLines));
  } catch {
    return '(sin registro)';
  }
}

let mainWindow: BrowserWindow | null = null;
let activeWebOrigin: string | null = null;
// The services of the current boot once they answer, so the assistant switch can republish them.
let activeAgentSession: AgentSessionTarget | null = null;
// Same per-launch capability the web child holds; re-seeded whenever the window regains focus.
let activeProxyCapability: string | null = null;
let appUpdate: AppUpdateController | null = null;
let autopilotRuntime: AutopilotDesktopRuntime | null = null;
let appUpdateCheckTimer: NodeJS.Timeout | null = null;
let appUpdateIntervalTimer: NodeJS.Timeout | null = null;

const APP_UPDATE_START_DELAY_MS = 8_000;
const APP_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;

// The path an assistant is told to launch; the bundled one only if the stable copy cannot exist.
let assistantMcp = { mcpPath: stableMcpExe, mcpCompact: false };

function refreshStableMcp(): void {
  const stable = syncStableMcp({ source: mcpExe, target: stableMcpExe });
  assistantMcp = { mcpPath: stable.path, mcpCompact: stable.problem === null || stable.path === mcpExe };
  bootFailures.mcpCopySynced(stable.problem);
}

// Runs inside quit and boot cleanup, so a file zv-mcp holds open must not stop them.
function clearAgentSession(): void {
  activeAgentSession = null;
  bootFailures.reset();
  try {
    removeAgentSession(agentSessionFile);
  } catch (err) {
    logLine(`[agent] could not remove the session file: ${String(err)}
`);
  }
}

/** Null if the window was closed or destroyed during an await. */
function aliveWindow(): BrowserWindow | null {
  return mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null;
}

// Loopback origins filled once boot() knows the ports.
const allowedOrigins = new Set<string>();

/** True if url's origin is one of the loopback servers we just spawned. */
function isLoopbackOrigin(url: string): boolean {
  try {
    return allowedOrigins.has(new URL(url).origin);
  } catch {
    return false;
  }
}

// loading.html lives at the app root (one level up from dist/).
const loadingHtmlPath = path.join(appRoot, 'loading.html');

// Only this file: URL is allowed under file:/ besides the error screen.
const loadingFileUrl = pathToFileURL(loadingHtmlPath).href;

// At most one main-process data: URL is trusted at a time (the error screen).
const allowedInternalUrls = new Set<string>();

// Error-screen retry href; will-navigate intercepts it and never resolves it.
const RETRY_URL = 'https://retry.cliphub.invalid/';
const CLOSE_ORPHANS_URL = 'https://close-orphans.cliphub.invalid/';
const CHOOSE_DATA_URL = 'https://choose-data.cliphub.invalid/';
const ORIGINAL_DATA_URL = 'https://original-data.cliphub.invalid/';

const windowFile = path.join(app.getPath('userData'), 'window.json');

// Guards mainWindow.reload() so a crash-loop in the renderer reloads once
// instead of hammering a dead server forever.
let renderProcessGoneReloaded = false;

let renderProcessGoneResetTimer: NodeJS.Timeout | null = null;

// After this, a later unrelated crash gets its own free reload.
const RENDER_CRASH_RESET_DELAY_MS = 60_000;

function createWindow(): BrowserWindow {
  const { bounds, isMaximized } = loadWindowState(windowFile);
  const win = new BrowserWindow({
    ...bounds,
    backgroundColor: BOOT_SURFACE,
    title: PRODUCT_NAME,
    webPreferences: {
      backgroundThrottling: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });
  mainWindow = win;
  win.on('page-title-updated', (event) => event.preventDefault());
  win.removeMenu();
  if (isMaximized) win.maximize();
  win.on('close', () => saveWindowBounds({ file: windowFile, window: aliveWindow(), log: logLine }));
  guardStudioClose(win, {
    quitting: () => quitting,
    orchestrator: () => activeAgentSession,
    shouldHideToTray: () => autopilotRuntime?.shouldHideToTray() ?? false,
    reportError: (error) => {
      logLine(`[close] could not read running work: ${error}\n`);
      telemetryClient.recordError({ component: 'electron', name: 'close.work_unreadable', stage: 'shutdown', class: 'orchestrator_unreachable', message: error });
    },
  });
  win.on('focus', () => {
    if (activeWebOrigin === null || activeProxyCapability === null) return;
    installProxyCapabilityCookie(win.webContents.session.cookies, activeWebOrigin, activeProxyCapability)
      .catch((err: unknown) => logLine(`[session] could not re-seed the proxy capability: ${String(err)}\n`));
  });
  win.on('closed', () => {
    mainWindow = null;
  });

  denyPopups(win.webContents, isLoopbackOrigin);

  // Only loopback, loading.html, and the current error data: URL may navigate.
  win.webContents.on('will-navigate', (event, url) => {
    if (url === RETRY_URL) {
      event.preventDefault();
      retryBoot();
      return;
    }
    if (url === CHOOSE_DATA_URL || url === ORIGINAL_DATA_URL) {
      event.preventDefault();
      void (url === CHOOSE_DATA_URL ? dataFolder.chooseForMissingDisk() : dataFolder.useOriginalForMissingDisk()).then((linked) => linked && retryBoot());
      return;
    }
    if (url === CLOSE_ORPHANS_URL) {
      event.preventDefault();
      orphanBoot.closeAndRetry();
      return;
    }
    if (url === loadingFileUrl || allowedInternalUrls.has(url) || isLoopbackOrigin(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    logLine(`[window] render process gone: ${JSON.stringify(details)}\n`);
    telemetryClient.recordError({
      component: 'renderer',
      name: 'renderer.process_gone',
      stage: 'runtime',
      class: 'process_gone',
    });
    if (quitting) return;
    if (renderProcessGoneResetTimer) {
      clearTimeout(renderProcessGoneResetTimer);
      renderProcessGoneResetTimer = null;
    }
    if (!renderProcessGoneReloaded) {
      renderProcessGoneReloaded = true;
      const alive = aliveWindow();
      if (alive !== null) alive.reload();
      // Reset after the delay so a later unrelated crash still gets one reload.
      renderProcessGoneResetTimer = setTimeout(() => {
        renderProcessGoneReloaded = false;
        renderProcessGoneResetTimer = null;
      }, RENDER_CRASH_RESET_DELAY_MS);
      return;
    }
    // Second crash in the window: reload did not help; stop looping.
    showErrorScreen(details.reason, { title: copy.crash, hint: copy.restart });
  });

  return win;
}

// True while the loading.html screen is the thing on screen, so
// setLoadingStatus knows whether its target element can even exist.
let loadingScreenShowing = false;

/** Updates the loading screen's #status line; a silent no-op once we've navigated away from it (real app, or error screen). */
function setLoadingStatus(text: string): void {
  const win = aliveWindow();
  if (win === null || !loadingScreenShowing) return;
  win.webContents
    .executeJavaScript(
      `(() => { const el = document.getElementById('status'); if (el) el.textContent = ${JSON.stringify(text)}; })()`,
    )
    .catch(() => {}); // the page may already be gone; never block boot on this
}

/** Renders the fatal-error screen as a data: URL, so it never depends on the servers that just failed or died. */
function showErrorScreen(err: unknown, screen: { title?: string; hint?: string; offerCloseOrphans?: boolean; chooseFolderUrl?: string; originalUrl?: string } = {}): void {
  loadingScreenShowing = false;
  const win = aliveWindow();
  if (win === null) return;
  const html = bootErrorScreenHtml({
    language, title: screen.title || copy.title, message: err, logFile, logTail: logTail(), retryUrl: RETRY_URL, closeOrphansUrl: CLOSE_ORPHANS_URL,
    offerCloseOrphans: screen.offerCloseOrphans ?? false, chooseFolderUrl: screen.chooseFolderUrl, originalUrl: screen.originalUrl, hint: screen.hint || copy.hint });
  const url = 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
  // Only the error screen currently on display is a trusted navigation
  // target; drop whatever the previous error screen (if any) allowed.
  allowedInternalUrls.clear();
  allowedInternalUrls.add(url);
  void win.loadURL(url).catch((loadErr: unknown) => {
    logLine(`[window] could not load error screen: ${String(loadErr)}\n`);
  });
}

interface BootAttempt {
  controller: AbortController;
  processes: ProcessSession;
}

interface BootFailureDetails {
  title?: string;
  hint?: string;
  logLabel?: string;
}

let activeBootAttempt: BootAttempt | null = null;

/** Mis vídeos is the door: it lists the videos, or offers the creation flows when there are none. */
async function loadStudio(webPort: number, proxyMutationCapability: string): Promise<void> {
  loadingScreenShowing = false;
  const win = aliveWindow();
  if (win === null) throw new Error('main window is unavailable');
  const webOrigin = `http://${LOOPBACK_HOST}:${webPort}`;
  activeProxyCapability = proxyMutationCapability;
  await installProxyCapabilityCookie(
    win.webContents.session.cookies,
    webOrigin,
    proxyMutationCapability,
  );
  const requestedURL = `${webOrigin}${deepLinks.consumeInitialPath()}`;
  let observedReplacement: SuccessfulNavigationEvidence | null = null;
  let resolveReplacement: ((evidence: SuccessfulNavigationEvidence) => void) | undefined;
  const replacementCompleted = new Promise<SuccessfulNavigationEvidence>((resolve) => {
    resolveReplacement = resolve;
  });
  const onDidNavigate = (
    _event: ElectronEvent,
    url: string,
    httpResponseCode: number,
  ): void => {
    const evidence = { url, httpResponseCode };
    if (!isSuccessfulInternalReplacement(requestedURL, evidence, webOrigin)) return;
    observedReplacement = evidence;
    resolveReplacement?.(evidence);
  };
  win.webContents.on('did-navigate', onDidNavigate);
  try {
    await win.loadURL(requestedURL);
  } catch (error) {
    if (observedReplacement === null && isAbortedNavigation(error)) {
      observedReplacement = await waitForNavigationEvidence(replacementCompleted, 5_000);
    }
    if (!isSupersededInternalNavigation(error, requestedURL, observedReplacement, webOrigin)) {
      throw error;
    }
  } finally {
    win.webContents.off('did-navigate', onDidNavigate);
  }
}

function waitForNavigationEvidence(
  evidence: Promise<SuccessfulNavigationEvidence>,
  timeoutMs: number,
): Promise<SuccessfulNavigationEvidence | null> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), timeoutMs);
    void evidence.then((value) => {
      clearTimeout(timeout);
      resolve(value);
    });
  });
}

// Generous overall deadline for each server to answer its health check.
const BOOT_HEALTH_TIMEOUT_MS = 60_000;

async function boot(): Promise<void> {
  if (quitting) return;
  if (activeBootAttempt !== null) throw new Error('cannot start a boot while another attempt is active');
  const attempt: BootAttempt = {
    controller: new AbortController(),
    processes: new ProcessSession({ logLine }),
  };
  activeBootAttempt = attempt;

  try {
    await runBootAttempt(attempt);
  } catch (err) {
    if (quitting || attempt.controller.signal.aborted || activeBootAttempt !== attempt) return;
    failBootAttempt(attempt, err);
  }
}

async function runBootAttempt(attempt: BootAttempt): Promise<void> {
  const bootStartedAt = performance.now();
  assertBootAttemptActive(attempt);
  clearAgentSession();
  // Reuse the existing window on retry instead of opening another one over the
  // error screen from the failed attempt.
  const existing = aliveWindow();
  const bootWindow = existing ?? createWindow();
  await bootWindow.loadFile(loadingHtmlPath);
  assertBootAttemptActive(attempt);
  loadingScreenShowing = true;
  setLoadingStatus(copy.start);
  allowedOrigins.clear();
  allowedInternalUrls.clear();

  const { missing, setAside } = checkDataFolder(dataPaths);
  dataFolder.reportSetAside(setAside);
  telemetryJournal.followLibrary(missing === null);
  if (missing !== null) {
    activeBootAttempt = null;
    logLine(`[data] the data folder is not available: ${missing}\n`);
    const originalUrl = originalLibrary(dataPaths) === null ? undefined : ORIGINAL_DATA_URL;
    showErrorScreen(missing, { title: copy.dataMissing, hint: copy.dataHint, chooseFolderUrl: CHOOSE_DATA_URL, originalUrl });
    return;
  }

  // Tracks can land in the background; the API rescans the music dir per request.
  provisionMusicLibrary({
    bundledMusicDir: resourcePath('music'),
    musicDir,
    signal: attempt.controller.signal,
    logLine,
  }).catch((err: unknown) => bootFailures.musicProvisionFailed(err, attempt.controller.signal.aborted));

  const security = createBootSecurityCapabilities();
  const { orchestrator: orchPort, web: webPort } = await allocateStableServicePorts({
    host: LOOPBACK_HOST,
    portsFile,
    logLine,
    signal: attempt.controller.signal,
  });
  assertBootAttemptActive(attempt);
  const orchestratorUrl = `http://${LOOPBACK_HOST}:${orchPort}`;
  const webOrigin = `http://${LOOPBACK_HOST}:${webPort}`;
  activeWebOrigin = webOrigin;
  allowedOrigins.add(`http://${LOOPBACK_HOST}:${orchPort}`);
  allowedOrigins.add(webOrigin);

  // The web server needs no tools, so its startup overlaps provisioning.
  // If the orchestrator port is taken meanwhile, the boot fails and the next attempt picks a new one.
  const web = attempt.processes.launch('web', process.execPath, [nextServer], {
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    CLIPHUB_LANGUAGE: language, PORT: String(webPort),
    HOSTNAME: LOOPBACK_HOST,
    ORCHESTRATOR_URL: orchestratorUrl,
    NODE_OPTIONS: '--max-old-space-size=256 --max-semi-space-size=8',
    ...webSecurityEnvironment(security),
    // Orchestrator unsets this itself; the Next child would inherit it.
    XAI_API_KEY: undefined,
  });

  setLoadingStatus(copy.tools);
  // A web crash meanwhile surfaces through childExited once provisioning ends.
  const toolEnv = await provisionRuntimeTools(
    {
      toolsDir: path.join(app.getPath('userData'), 'tools'),
      bundledHLAEArchive: resourcePath('hlae', PINNED_HLAE_TOOL.archiveName),
      resolveLatestHLAE: fetchLatestHLAERelease,
      logLine,
      signal: attempt.controller.signal,
    },
    (name, detail) =>
      setLoadingStatus(`${copy.prepare} ${RUNTIME_TOOL_LABELS[name]}${detail ? ` (${detail})` : ''}…`),
  );
  assertBootAttemptActive(attempt);

  setLoadingStatus(copy.start);
  const orch = attempt.processes.launch(
    'orchestrator',
    orchestratorExe,
    [],
    createOrchestratorEnvironment({
      dataDir,
      httpAddress: `${LOOPBACK_HOST}:${orchPort}`,
      webOrigin,
      musicDir,
      recorderPath: recorderExe,
      overlayRendererPath: process.execPath,
      overlayRendererApp: app.isPackaged ? undefined : app.getAppPath(),
      securityEnvironment: orchestratorSecurityEnvironment(security),
      toolEnvironment: { ...toolEnv, ...savedCS2Environment(savedCS2File, process.env) },
      steamEnvironment: steamEnvironment(process.env), studioVersion: app.getVersion(),
      jobHolder: process.platform === 'win32' ? { pid: process.pid, memberPids: [web.pid] } : undefined,
    }),
  );

  // Either child dying is terminal during either health wait. Cancelling the
  // attempt also tears down whichever HTTP poll loses the race.
  const childExited = Promise.race([orch.exited, web.exited]);
  await waitForDesktopServices({
    orchestratorUrl,
    webUrl: `http://${LOOPBACK_HOST}:${webPort}/`,
    timeoutMs: BOOT_HEALTH_TIMEOUT_MS,
    signal: attempt.controller.signal,
    childExited,
  });
  assertBootAttemptActive(attempt);
  const running: AgentSessionTarget = { orchestratorUrl, token: security.mutationToken, webOrigin, studioVersion: app.getVersion() };
  activeAgentSession = running;
  const assistantAccess = readAgentAccess(agentAccessFile);
  if (assistantAccess.enabled) refreshStableMcp();
  try {
    writeAgentSession({ sessionFile: agentSessionFile, ...assistantAccess, ...running });
  } catch (err) {
    bootFailures.agentSessionFailed(err);
  }

  const watchPostBoot = (child: LaunchedProcess): void => {
    attempt.processes.watchUnexpectedExit(child, (err: unknown) => {
      if (quitting || activeBootAttempt !== attempt) return;
      failBootAttempt(attempt, err, {
        title: copy.stopped,
        hint: copy.reopen,
        logLabel: 'post-boot crash',
      });
    });
  };
  watchPostBoot(orch);
  watchPostBoot(web);

  setLoadingStatus(copy.ready);
  allowedInternalUrls.clear();
  await loadStudio(webPort, security.proxyMutationCapability);
  assertBootAttemptActive(attempt);
  telemetryClient.recordSpan({
    component: 'electron',
    name: 'desktop.boot',
    stage: 'boot',
    outcome: 'ok',
    durationMS: performance.now() - bootStartedAt,
  });
  scheduleAppUpdateChecks();
}

function failBootAttempt(attempt: BootAttempt, err: unknown, details: BootFailureDetails = {}): void {
  if (activeBootAttempt !== attempt) return;
  attempt.controller.abort();
  clearAgentSession();
  const stopped = attempt.processes.stop();
  if (stopped) activeBootAttempt = null;
  allowedOrigins.clear();
  allowedInternalUrls.clear();
  activeWebOrigin = null;
  activeProxyCapability = null;
  logLine(`[boot] ${details.logLabel ?? 'failed'}: ${String(err)}\n`);
  telemetryClient.recordError({
    component: 'electron',
    name: 'desktop.boot_failed',
    stage: 'boot',
    class: 'boot_failed',
    message: err,
  });
  if (quitting) return;
  showErrorScreen(err, details);
  void orphanBoot.offer(err, details.title);
}

function assertBootAttemptActive(attempt: BootAttempt): void {
  if (quitting || attempt.controller.signal.aborted || activeBootAttempt !== attempt) {
    throw new Error('boot attempt cancelled');
  }
}

function stopActiveBootAttempt(): boolean {
  const attempt = activeBootAttempt;
  clearAgentSession();
  allowedOrigins.clear();
  allowedInternalUrls.clear();
  activeWebOrigin = null;
  activeProxyCapability = null;
  if (attempt === null) return true;
  attempt.controller.abort();
  const stopped = attempt.processes.stop();
  if (stopped && activeBootAttempt === attempt) activeBootAttempt = null;
  return stopped;
}

// Guards against overlapping boot() runs from startup and Retry.
let booting = false;
const orphanBoot = createOrphanBootActions({
  orchestratorExe, studioExe: process.execPath, enabled: process.platform === 'win32', idle: () => !quitting && !booting && activeBootAttempt === null,
  logLine, recordError: (error) => telemetryClient.recordError({ component: 'electron', stage: 'boot', ...error }), showError: showErrorScreen, retryBoot,
});

const dataPaths = dataFolderPaths(app.getPath('userData'), dataDir);
const dataFolder = createDataFolderDesktop({
  paths: dataPaths, workerRoots: [path.dirname(orchestratorExe), path.join(app.getPath('userData'), 'tools')],
  window: aliveWindow, orchestrator: () => activeAgentSession, status: setLoadingStatus, copy, log: logLine,
  stopServices: async () => {
    if (booting || !stopActiveBootAttempt()) return false;
    telemetryJournal.poll();
    telemetryJournal.followLibrary(false);
    await aliveWindow()?.loadFile(loadingHtmlPath);
    loadingScreenShowing = true;
    return true;
  },
  resumeServices: retryBoot,
});

function runBoot(): void {
  if (booting || quitting || dataFolder.moving()) return;
  booting = true;
  boot()
    .catch((err: unknown) => logLine(`[boot] unexpected error: ${String(err)}\n`))
    .finally(() => {
      booting = false;
    });
}

function retryBoot(): void {
  if (booting || quitting) return;
  const previous = activeBootAttempt?.processes;
  if (!stopActiveBootAttempt()) {
    const notice = reportBlockedRetry(previous?.unstopped() ?? [], { logLine, recordError: (input) => telemetryClient.recordError(input) });
    return showErrorScreen(notice.message, { title: notice.title, hint: notice.hint });
  }
  runBoot();
}

function trustedSettingsSender(event: IpcMainInvokeEvent): boolean {
  const win = aliveWindow();
  const senderFrame = event.senderFrame;
  return isTrustedSettingsSender({
    expectedOrigin: activeWebOrigin,
    expectedWebContentsID: win?.webContents.id ?? null,
    isMainFrame: win !== null && senderFrame !== null && senderFrame === win.webContents.mainFrame,
    senderURL: senderFrame?.url ?? '',
    senderWebContentsID: event.sender.id,
  });
}

function settingsFailure(error: string): { error: string; ok: false } {
  return { error, ok: false };
}

function captureFixHost(): Parameters<typeof runCaptureFix>[1] {
  return {
    savedCS2File,
    logLine,
    openSteam: () => shell.openExternal('steam://open/main'),
    pickCS2: async () => {
      const win = aliveWindow();
      if (win === null) return null;
      const picked = await dialog.showOpenDialog(win, {
        title: 'cs2.exe',
        properties: ['openFile'],
        filters: [{ name: 'cs2.exe', extensions: ['exe'] }],
      });
      return picked.canceled ? null : (picked.filePaths[0] ?? null);
    },
    restart: async () => {
      const win = aliveWindow();
      const work = await readOrchestratorWork(activeAgentSession, (error) => logLine(`[capture] could not read running work: ${error}\n`));
      if (win !== null && work !== null && work !== WORK_UNREADABLE) {
        const answer = await dialog.showMessageBox(win, closePrompt(work));
        if (answer.response !== 1) return;
      }
      restartRequested = true;
      app.quit();
    },
  };
}

function registerStudioSettingsIPC(): void {
  ipcMain.handle(STUDIO_SETTINGS_CHANNEL, (event, value: unknown): unknown => {
    if (!trustedSettingsSender(event)) return settingsFailure('Solicitud de Ajustes rechazada.');
    let request;
    try {
      request = parseStudioSettingsRequest(value);
    } catch {
      return settingsFailure('Solicitud de Ajustes no válida.');
    }
    if (request.action === 'set-language') return saveLanguage(languageFile, request.language);
    if (request.action === 'release-notes-seen') return releaseNotes.markSeen();
    if (request.action === 'telemetry-status' || request.action === 'telemetry-update') {
      return handleTelemetrySettingsAction(request, { client: telemetryClient, journal: telemetryJournal, diagnosticLogs, log: logLine });
    }
    if (request.action === 'startup-status' || request.action === 'startup-update') {
      if (autopilotRuntime === null) return settingsFailure('Ajustes de inicio no disponibles.');
      return handleStartupSettingsAction(request, autopilotRuntime.startupSettings);
    }
    if (request.action === 'assistant-status') {
      return { ...readAgentAccess(agentAccessFile), ...assistantMcp };
    }
    if (request.action === 'assistant-update') {
      const access = nextAgentAccess(readAgentAccess(agentAccessFile), request);
      try {
        if (access.enabled) refreshStableMcp();
        setAgentAccess({ accessFile: agentAccessFile, sessionFile: agentSessionFile, ...access, running: activeAgentSession });
        bootFailures.agentSessionPublished();
      } catch (error) {
        logLine(`[agent] could not save assistant access: ${String(error)}\n`);
        return settingsFailure('No se pudo guardar el acceso de asistentes.');
      }
      return { ...access, ...assistantMcp };
    }
    if (request.action === 'playback-info') {
      const read = readPlaybackInfo(
        gpuInformationReady,
        { electron: process.versions.electron, chromium: process.versions.chrome },
        () => ({
          hardwareAccelerationEnabled: app.isHardwareAccelerationEnabled(),
          videoDecodeStatus: app.getGPUFeatureStatus().video_decode,
        }),
        playbackInfoCache,
        Date.now(),
      );
      playbackInfoCache = read.cache;
      return read.info;
    }
    if (request.action === 'data-folder-status') return dataFolder.status();
    if (request.action === 'data-folder-choose') return dataFolder.choose();
    if (request.action === 'data-folder-delete-original') return dataFolder.deleteOriginal();
    if (request.action === 'capture-fix') return runCaptureFix(request.fix, captureFixHost());
    const teamspeak = { packagePath: resourcePath('bin', TEAMSPEAK_PLUGIN_FILE), exists: fs.existsSync, openPath: (file: string) => shell.openPath(file), logLine };
    if (request.action === 'teamspeak-plugin-install') return openTeamSpeakPlugin(teamspeak);
    return { version: app.getVersion(), build: app.isPackaged ? 'production' : 'development', electronVersion: process.versions.electron, chromiumVersion: process.versions.chrome, language: readLanguage(languageFile), localeCountry: app.getLocaleCountryCode(), releaseNotesSeen: releaseNotes.seen() };
  });
}

function registerStudioTelemetryIPC(): void {
  ipcMain.handle(STUDIO_TELEMETRY_EVENT_CHANNEL, (event, value: unknown): { ok: boolean } => {
    if (!trustedSettingsSender(event)) return { ok: false };
    return recordRendererTelemetryEvent(value, telemetryClient);
  });
}

function registerStudioClipboardIPC(): void {
  ipcMain.handle(STUDIO_CLIPBOARD_CHANNEL, (event, value: unknown): { ok: boolean; error?: string } => {
    if (!trustedSettingsSender(event)) return { ok: false, error: 'Solicitud de portapapeles rechazada.' };
    try {
      const request = parseClipboardWriteRequest(value);
      clipboard.writeText(request.text);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Solicitud de portapapeles no válida.' };
    }
  });
}

function registerAppUpdateIPC(): void {
  const controller = new AppUpdateController(createDefaultAppUpdateHost({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    platform: process.platform,
    updatesDirectory: path.join(app.getPath('userData'), 'updates'),
    spawnInstaller: spawnVerifiedInstaller,
    reportError: (phase, error) => {
      telemetryClient.recordError({
        component: 'electron', name: 'update.failed', stage: 'update', class: phase, message: error,
      });
      void telemetryClient.flush();
    },
    quitApp: () => app.quit(),
    log: logLine, orchestrator: () => activeAgentSession,
    workerRoots: [path.dirname(orchestratorExe), path.join(app.getPath('userData'), 'tools')],
  }));
  appUpdate = controller;
  controller.subscribe((status) => {
    const win = aliveWindow();
    if (win === null) return;
    win.webContents.send(APP_UPDATE_STATUS_CHANNEL, status);
  });
  ipcMain.handle(APP_UPDATE_CHANNEL, (event, value: unknown): unknown => {
    if (!trustedSettingsSender(event)) return { ok: false, error: 'Solicitud de actualización rechazada.' };
    try {
      const request = parseAppUpdateRequest(value);
      if (request.action === 'status') return controller.status();
      if (request.action === 'check') {
        void controller.check();
        return { ok: true };
      }
      void controller.install();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Solicitud de actualización no válida.' };
    }
  });
}

function scheduleAppUpdateChecks(): void {
  if (appUpdate === null || !app.isPackaged) return;
  if (appUpdateCheckTimer) clearTimeout(appUpdateCheckTimer);
  if (appUpdateIntervalTimer) clearInterval(appUpdateIntervalTimer);
  appUpdateCheckTimer = setTimeout(() => void appUpdate?.checkInBackground(), APP_UPDATE_START_DELAY_MS);
  appUpdateIntervalTimer = setInterval(() => void appUpdate?.checkInBackground(), APP_UPDATE_INTERVAL_MS);
  appUpdateCheckTimer.unref();
  appUpdateIntervalTimer.unref();
}

function disposeAppUpdate(): void {
  if (appUpdateCheckTimer) {
    clearTimeout(appUpdateCheckTimer);
    appUpdateCheckTimer = null;
  }
  if (appUpdateIntervalTimer) {
    clearInterval(appUpdateIntervalTimer);
    appUpdateIntervalTimer = null;
  }
  appUpdate?.dispose();
  appUpdate = null;
}

// Prevent crash watchers and retries from fighting an intentional shutdown.
let quitting = false;

function shutdown(): void {
  stopActiveBootAttempt();
}

const deepLinks = createDeepLinkCoordinator({ app, initialArgv: process.argv, window: aliveWindow, webOrigin: () => activeWebOrigin, isReady: () => !loadingScreenShowing, log: logLine });
app.whenReady().then(() => {
  const downloads = new StreamDownloads();
  session.defaultSession.on('will-download', (_event, item, contents) => {
    if (contents?.id !== aliveWindow()?.webContents.id) return;
    const key = downloads.key(item.getURL(), activeWebOrigin);
    if (!key) return;
    item.once('done', (_doneEvent, state) => {
      if (state === 'completed' && item.getSavePath()) downloads.completed(key, item.getSavePath());
    });
  });
  ipcMain.handle('cliphub:stream-download', (event, value: unknown): boolean => trustedSettingsSender(event)
    && downloads.handle({ value, webOrigin: activeWebOrigin, reveal: (file) => shell.showItemInFolder(file) }));
  // Electron 43 exposes URL/main-frame details here, but no user-gesture flag.
  // Chromium still requires transient user activation for ordinary DOM fullscreen.
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback, details) => {
      const win = aliveWindow();
      callback(
        isAllowedStudioPermission({
          permission,
          expectedOrigin: activeWebOrigin,
          expectedWebContentsID: win?.webContents.id ?? null,
          requestingWebContentsID: webContents.id,
          requestingOrigin: details.requestingUrl,
          isMainFrame: details.isMainFrame,
          windowFocused: win?.isFocused() === true,
        }),
      );
    },
  );
  session.defaultSession.setPermissionCheckHandler(
    (webContents, permission, requestingOrigin, details) => {
      const win = aliveWindow();
      return isAllowedStudioPermission({
        permission,
        expectedOrigin: activeWebOrigin,
        expectedWebContentsID: win?.webContents.id ?? null,
        requestingWebContentsID: webContents?.id ?? null,
        requestingOrigin,
        requestingURL: details.requestingUrl,
        isMainFrame: details.isMainFrame,
        windowFocused: win?.isFocused() === true,
      });
    },
  );
  registerStudioSettingsIPC();
  registerStudioTelemetryIPC();
  registerStudioClipboardIPC();
  const saveFiles = { isTrustedSender: trustedSettingsSender, parentWindow: aliveWindow, log: logLine };
  registerReportPdfIPC(saveFiles);
  registerReplayGifIPC(saveFiles);
  registerAppUpdateIPC();
  registerMatchModeIPC({ isTrustedSender: trustedSettingsSender, webOrigin: () => activeWebOrigin, isLoopbackOrigin, backgroundColor: BOOT_SURFACE });
  const studioShown = (): string | null => (loadingScreenShowing || !readAgentAccess(agentAccessFile).enabled ? null : activeWebOrigin);
  const routeInApp = ipcRouter({ ipc: ipcMain, window: aliveWindow });
  deepLinks.wireReady(routeInApp, app);
  autopilotRuntime = createAutopilotDesktopRuntime({ userData: app.getPath('userData'), appRoot, resourcePath, aliveWindow, webOrigin: () => activeWebOrigin, orchestrator: () => activeAgentSession, quitting: () => quitting, quitApp: () => app.quit(), routeInApp, logLine });
  watchOpenRequests({ userData: app.getPath('userData'), window: aliveWindow, webOrigin: studioShown, log: logLine, routeInApp });
  telemetryClient.start();
  telemetryJournal.start();
  diagnosticLogs?.start();
  diagnosticLogs?.record({ event: 'desktop.runtime', message: `Studio ${app.getVersion()} platform=${process.platform} arch=${process.arch} electron=${process.versions.electron} chromium=${process.versions.chrome} node=${process.versions.node}` });
  runBoot();
});

app.on('window-all-closed', () => {
  if (autopilotRuntime?.shouldQuitOnAllClosed() ?? true) app.quit();
});
app.on('will-quit', () => {
  if (restartRequested) app.relaunch();
});
app.on('before-quit', () => {
  quitting = true;
  dataFolder.abort();
  autopilotRuntime?.dispose();
  autopilotRuntime = null;
  telemetryJournal.stop();
  telemetryClient.stop();
  diagnosticLogs?.record({ event: 'desktop.stopping', message: 'Studio shutdown requested' });
  diagnosticLogs?.stop();
  disposeAppUpdate();
  shutdown();
});
process.on('exit', shutdown);
