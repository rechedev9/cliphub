import { dialog, type BrowserWindow } from 'electron';
import { createCloseGuard } from './close-guard';
import { closePrompt, readRunningWork, WORK_UNREADABLE } from './studio-work';

export interface StudioCloseOptions {
  quitting(): boolean;
  orchestrator(): { orchestratorUrl: string; token: string } | null;
  reportError(error: string): void;
}

export function guardStudioClose(win: BrowserWindow, options: StudioCloseOptions): void {
  win.on('close', createCloseGuard({
    quitting: options.quitting,
    runningWork: async () => {
      const target = options.orchestrator();
      if (target === null) return null;
      const work = await readRunningWork({ ...target, fetch: (url, init) => fetch(url, init), onError: options.reportError });
      return work === WORK_UNREADABLE ? null : work;
    },
    confirm: async (work) => (await dialog.showMessageBox(win, closePrompt(work))).response === 1,
    closeWindow: () => {
      if (!win.isDestroyed()) win.close();
    },
  }));
}
