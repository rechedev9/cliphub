import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app, dialog, Menu, nativeImage, Notification, Tray, type BrowserWindow } from 'electron';
import { AutopilotNotifier } from './autopilot-notifier';
import { PRODUCT_NAME } from './product-name';
import { DesktopStartupSettingsStore } from './startup-settings';
import { bringForward, type OpenRequest } from './studio-raise';
import type { OrchestratorTarget } from './studio-work';
import { createStudioTrayController, trayQuitPrompt, type StudioTrayController } from './tray';

export interface AutopilotDesktopDeps {
  userData: string;
  appRoot: string;
  resourcePath: (...parts: string[]) => string;
  aliveWindow: () => BrowserWindow | null;
  webOrigin: () => string | null;
  orchestrator: () => OrchestratorTarget | null;
  quitting: () => boolean;
  quitApp: () => void;
  routeInApp: (request: OpenRequest) => Promise<boolean>;
  logLine: (text: string) => void;
}

export interface AutopilotDesktopRuntime {
  startupSettings: DesktopStartupSettingsStore;
  tray: StudioTrayController;
  notifier: AutopilotNotifier;
  shouldHideToTray: () => boolean;
  shouldQuitOnAllClosed: () => boolean;
  openInicio: () => void;
  dispose: () => void;
}

function resolveTrayIconPath(deps: AutopilotDesktopDeps): string | null {
  const candidates = [
    deps.resourcePath('icon.ico'),
    path.join(deps.appRoot, 'build', 'icon.ico'),
    path.join(deps.appRoot, 'build', 'icon-512.png'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function createAutopilotDesktopRuntime(deps: AutopilotDesktopDeps): AutopilotDesktopRuntime {
  const startupSettings = new DesktopStartupSettingsStore({
    filePath: path.join(deps.userData, 'desktop-startup.json'),
    applyLaunchAtLogin: (openAtLogin) => {
      if (process.platform !== 'win32') return;
      app.setLoginItemSettings({ openAtLogin });
    },
    log: deps.logLine,
  });
  startupSettings.syncLoginItem();

  const openInicio = (): void => {
    const win = deps.aliveWindow();
    if (win === null) return;
    bringForward(win);
    const origin = deps.webOrigin();
    if (origin === null) return;
    let onStudio = false;
    try {
      onStudio = new URL(win.webContents.getURL()).origin === origin;
    } catch {
      onStudio = false;
    }
    if (onStudio) {
      const id = randomBytes(16).toString('hex');
      void deps.routeInApp({ id, path: '/inicio' }).then((taken) => {
        if (!taken && !win.isDestroyed()) {
          void win.loadURL(`${origin}/inicio`);
        }
      });
      return;
    }
    void win.loadURL(`${origin}/inicio`);
  };

  const notifier = new AutopilotNotifier({
    stateFilePath: path.join(deps.userData, 'autopilot-notifier.json'),
    orchestrator: deps.orchestrator,
    notificationsEnabled: () => startupSettings.get().notificationsEnabled,
    openInicio,
    log: deps.logLine,
    showNotification: (payload) => {
      if (!Notification.isSupported()) return;
      const iconPath = resolveTrayIconPath(deps);
      const notice = new Notification({
        title: payload.title,
        body: payload.body,
        ...(iconPath ? { icon: iconPath } : {}),
      });
      notice.on('click', () => payload.onClick());
      notice.show();
    },
  });

  const tray = createStudioTrayController({
    productName: PRODUCT_NAME,
    openStudio: () => bringForward(deps.aliveWindow()),
    scanAutopilot: () => notifier.triggerScanAndNotify(),
    orchestrator: deps.orchestrator,
    shouldHideToTray: () => startupSettings.get().closeToTray,
    quitting: deps.quitting,
    quitApp: deps.quitApp,
    reportError: (error) => deps.logLine(`[tray] ${error}\n`),
    confirmQuitWithWork: async (work) => {
      const win = deps.aliveWindow();
      if (win === null) return true;
      const result = await dialog.showMessageBox(win, trayQuitPrompt(work));
      return result.response === 1;
    },
    createTray: () => {
      const iconPath = resolveTrayIconPath(deps);
      const image = iconPath ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
      if (image.isEmpty()) return null;
      const instance = new Tray(image);
      return {
        setToolTip: (tip) => instance.setToolTip(tip),
        setContextMenu: (items) => {
          instance.setContextMenu(Menu.buildFromTemplate(items.map((item) => ({
            label: item.label,
            click: item.click,
          }))));
        },
        onClick: (listener) => {
          instance.on('click', listener);
        },
        destroy: () => instance.destroy(),
      };
    },
  });

  notifier.start();

  return {
    startupSettings,
    tray,
    notifier,
    shouldHideToTray: () => tray.isActive() && startupSettings.get().closeToTray,
    shouldQuitOnAllClosed: () => deps.quitting() || !tray.isActive() || !startupSettings.get().closeToTray,
    openInicio,
    dispose: () => {
      notifier.stop();
      tray.dispose();
    },
  };
}
