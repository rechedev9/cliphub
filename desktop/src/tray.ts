import { closePrompt, readOrchestratorWork, WORK_UNREADABLE, type OrchestratorTarget, type RunningWork } from './studio-work.ts';

export interface TrayMenuTemplateItem {
  label: string;
  click: () => void;
}

export interface TrayHandle {
  setToolTip(tip: string): void;
  setContextMenu(items: TrayMenuTemplateItem[]): void;
  onClick(listener: () => void): void;
  destroy(): void;
}

export interface StudioTrayHost {
  productName: string;
  createTray: () => TrayHandle | null;
  openStudio: () => void;
  scanAutopilot: () => Promise<void>;
  confirmQuitWithWork: (work: RunningWork) => Promise<boolean>;
  orchestrator: () => OrchestratorTarget | null;
  shouldHideToTray: () => boolean;
  quitting: () => boolean;
  quitApp: () => void;
  reportError: (error: string) => void;
}

export interface StudioTrayController {
  isActive(): boolean;
  handleWindowClose(event: { preventDefault(): void }, hideWindow: () => void, fallbackClose: (event: { preventDefault(): void }) => void): void;
  openStudio(): void;
  scanNow(): Promise<void>;
  requestQuit(): Promise<void>;
  dispose(): void;
}

export function createStudioTrayController(host: StudioTrayHost): StudioTrayController {
  const tray = host.createTray();
  let quitBusy = false;

  const requestQuit = async (): Promise<void> => {
    if (quitBusy) return;
    quitBusy = true;
    try {
      const work = await readOrchestratorWork(host.orchestrator(), host.reportError);
      if (work !== null && work !== WORK_UNREADABLE) {
        host.openStudio();
        const confirmed = await host.confirmQuitWithWork(work);
        if (!confirmed) return;
      }
      host.quitApp();
    } finally {
      quitBusy = false;
    }
  };

  if (tray !== null) {
    tray.setToolTip(host.productName);
    tray.setContextMenu([
      { label: 'Abrir Studio', click: () => host.openStudio() },
      { label: 'Buscar partidas nuevas', click: () => void host.scanAutopilot() },
      { label: 'Salir', click: () => void requestQuit() },
    ]);
    tray.onClick(() => host.openStudio());
  }

  return {
    isActive: () => tray !== null,
    handleWindowClose: (event, hideWindow, fallbackClose) => {
      if (host.quitting()) return;
      if (tray !== null && host.shouldHideToTray()) {
        event.preventDefault();
        hideWindow();
        return;
      }
      fallbackClose(event);
    },
    openStudio: () => host.openStudio(),
    scanNow: () => host.scanAutopilot(),
    requestQuit,
    dispose: () => {
      tray?.destroy();
    },
  };
}

export function trayQuitPrompt(work: RunningWork): ReturnType<typeof closePrompt> {
  return closePrompt(work);
}
