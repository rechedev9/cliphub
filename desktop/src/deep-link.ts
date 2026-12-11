import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { isStorePackage } from './store-package.ts';
import { bringForward, isStudioPagePath, type OpenRequest, type RaisableWindow } from './studio-raise.ts';

export const DEEP_LINK_SCHEME = 'socialpro' as const;
const MAX_DEEP_LINK_LENGTH = 512;
const FACEIT_ROOM_ID_RE = /^[0-9]{1,8}-[0-9a-f-]{8,64}$/i;
const SINGLE_SEGMENT_RE = /^\/([^/]+)$/;
const UNSAFE_RAW_CHARS_RE = /[\x00-\x20\x7f\\%]/;

export interface ProtocolClientApp {
  setAsDefaultProtocolClient(protocol: string, path?: string, args?: string[]): boolean;
}

export interface RegisterProtocolOptions {
  readonly defaultApp?: boolean;
  readonly execPath?: string;
  readonly argv?: readonly string[];
  readonly windowsStore?: boolean;
}

export interface DeepLinkApp extends ProtocolClientApp {
  on(event: 'second-instance', listener: (event: unknown, argv: readonly string[]) => void): unknown;
}

export interface DeepLinkCoordinatorOptions {
  readonly app?: DeepLinkApp;
  readonly initialArgv: readonly string[];
  readonly window: () => RaisableWindow | null;
  readonly webOrigin: () => string | null;
  readonly isReady: () => boolean;
  readonly log: (text: string) => void;
}

export interface DeepLinkCoordinator {
  consumeInitialPath(): string;
  wireReady(routeInApp: (request: OpenRequest) => Promise<boolean>, protocolApp: ProtocolClientApp, options?: RegisterProtocolOptions): void;
  handleSecondInstance(argv: readonly string[]): Promise<void>;
}

export function parseDeepLinkPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_DEEP_LINK_LENGTH) return null;
  if (UNSAFE_RAW_CHARS_RE.test(raw)) return null;
  if (!raw.toLowerCase().startsWith(`${DEEP_LINK_SCHEME}://`)) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${DEEP_LINK_SCHEME}:`) return null;
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') return null;
  if (parsed.search !== '' || parsed.hash !== '') return null;

  const host = parsed.hostname.toLowerCase();
  if (host === 'inicio') {
    return parsed.pathname === '' || parsed.pathname === '/' ? '/inicio' : null;
  }
  if (host === 'importar') {
    return parsed.pathname === '' || parsed.pathname === '/' ? '/shorts' : null;
  }
  if (host === 'faceit-match') {
    const match = SINGLE_SEGMENT_RE.exec(parsed.pathname);
    if (match === null) return null;
    const roomId = match[1];
    if (roomId === undefined || !FACEIT_ROOM_ID_RE.test(roomId)) return null;
    const target = `/partidas/faceit/${roomId}`;
    return isStudioPagePath(target) ? target : null;
  }
  return null;
}

export function extractDeepLinkFromArgv(argv: readonly string[]): string | null {
  for (const arg of argv) {
    const target = parseDeepLinkPath(arg);
    if (target !== null) return target;
  }
  return null;
}

export function registerDeepLinkProtocol(
  protocolApp: ProtocolClientApp,
  options: RegisterProtocolOptions = {},
): boolean {
  if (options.windowsStore ?? isStorePackage()) return true;
  try {
    if (options.defaultApp && options.execPath && options.argv && options.argv.length >= 2) {
      const entry = options.argv[1];
      if (entry !== undefined) {
        return protocolApp.setAsDefaultProtocolClient(DEEP_LINK_SCHEME, options.execPath, [path.resolve(entry)]);
      }
    }
    return protocolApp.setAsDefaultProtocolClient(DEEP_LINK_SCHEME);
  } catch {
    return false;
  }
}

export function createDeepLinkCoordinator(options: DeepLinkCoordinatorOptions): DeepLinkCoordinator {
  let pendingPath: string | null = extractDeepLinkFromArgv(options.initialArgv);
  let routeInApp: ((request: OpenRequest) => Promise<boolean>) | null = null;

  async function navigateInWindow(targetPath: string): Promise<void> {
    const win = options.window();
    const origin = options.webOrigin();
    if (win === null || origin === null || !options.isReady()) {
      pendingPath = targetPath;
      return;
    }
    let url: URL;
    try {
      url = new URL(targetPath, origin);
    } catch {
      return;
    }
    if (url.origin !== origin) return;
    let onStudio = false;
    try {
      onStudio = new URL(win.webContents.getURL()).origin === origin;
    } catch {
      onStudio = false;
    }
    if (onStudio && routeInApp !== null) {
      const routed = await routeInApp({ id: randomUUID().replaceAll('-', ''), path: targetPath });
      if (routed) return;
    }
    try {
      await win.loadURL(url.href);
    } catch (err) {
      options.log(`[deep-link] could not open ${url.pathname}: ${String(err)}\n`);
    }
  }

  const coordinator: DeepLinkCoordinator = {
    consumeInitialPath(): string {
      const target = pendingPath ?? '/inicio';
      pendingPath = null;
      return target;
    },
    wireReady(
      nextRouteInApp: (request: OpenRequest) => Promise<boolean>,
      protocolApp: ProtocolClientApp,
      protocolOptions?: RegisterProtocolOptions,
    ): void {
      routeInApp = nextRouteInApp;
      registerDeepLinkProtocol(protocolApp, protocolOptions);
    },
    async handleSecondInstance(argv: readonly string[]): Promise<void> {
      bringForward(options.window());
      const target = extractDeepLinkFromArgv(argv);
      if (target === null) return;
      await navigateInWindow(target);
    },
  };
  if (options.app !== undefined) {
    options.app.on('second-instance', (_event, argv) => {
      void coordinator.handleSecondInstance(argv);
    });
  }
  return coordinator;
}
