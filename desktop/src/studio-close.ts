import { dialog, type BrowserWindow } from 'electron';
import { createCloseGuard } from './close-guard';
import { closePrompt, readOrchestratorWork, WORK_UNREADABLE, type OrchestratorTarget } from './studio-work';

export interface StudioCloseOptions {
  quitting(): boolean;
  orchestrator(): OrchestratorTarget | null;
  reportError(error: string): void;
}

export function guardStudioClose(win: BrowserWindow, options: StudioCloseOptions): void {
  win.on('close', createCloseGuard({
    quitting: options.quitting,
    runningWork: async () => {
      const work = await readOrchestratorWork(options.orchestrator(), options.reportError);
      return work === WORK_UNREADABLE ? null : work;
    },
    confirm: async (work) => (await dialog.showMessageBox(win, closePrompt(work))).response === 1,
    closeWindow: () => {
      if (!win.isDestroyed()) win.close();
    },
  }));
}
