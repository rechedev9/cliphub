import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';

import { confirmStudioRestart } from './studio-restart';
import { closePrompt, readOrchestratorWork, WORK_UNREADABLE, type OrchestratorTarget } from './studio-work';

export const STUDIO_RESTART_CHANNEL = 'cliphub:restart';

export interface StudioRestartIPCOptions {
  isTrustedSender(event: IpcMainInvokeEvent): boolean;
  window(): BrowserWindow | null;
  orchestrator(): OrchestratorTarget | null;
  reportError(error: string): void;
  markQuitting(): void;
}

export function registerStudioRestartIPC(options: StudioRestartIPCOptions): void {
  ipcMain.handle(STUDIO_RESTART_CHANNEL, async (event): Promise<{ ok: boolean; error?: string }> => {
    if (!options.isTrustedSender(event)) return { ok: false, error: 'Solicitud de reinicio rechazada.' };
    const win = options.window();
    const restarted = await confirmStudioRestart({
      runningWork: () => readOrchestratorWork(options.orchestrator(), options.reportError).then((work) => (work === WORK_UNREADABLE ? null : work)),
      confirm: async (work) => {
        if (win === null || win.isDestroyed()) return false;
        return (await dialog.showMessageBox(win, closePrompt(work))).response === 1;
      },
      relaunch: () => {
        options.markQuitting();
        app.relaunch();
        app.quit();
      },
    });
    return { ok: restarted };
  });
}

