import { app, dialog, type BrowserWindow } from 'electron';
import * as path from 'node:path';
import { DataFolderController, type DataFolderQuestion } from './data-folder-controller.ts';
import { formatBytes, type DataPaths, type MoveProgress } from './data-folder.ts';
import { PRODUCT_NAME } from './product-name.ts';
import { findStrayWorkers } from './studio-jobs.ts';
import { markLibraryMove, readMoveBlocker, type OrchestratorTarget } from './studio-work.ts';

export interface DataFolderDesktopOptions {
  paths: DataPaths;
  workerRoots: readonly string[];
  window(): BrowserWindow | null;
  orchestrator(): OrchestratorTarget | null;
  stopServices(): Promise<boolean>;
  resumeServices(): void;
  status(text: string): void;
  copy: { moving: string; verifying: string };
  log(line: string): void;
}

export function createDataFolderDesktop(options: DataFolderDesktopOptions): DataFolderController {
  const userData = app.getPath('userData');
  let shown = '';
  const messageBox = (box: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> => {
    const win = options.window();
    return win === null ? dialog.showMessageBox(box) : dialog.showMessageBox(win, box);
  };
  const controller = new DataFolderController({
    paths: options.paths,
    forbidden: [userData, path.dirname(process.execPath), process.resourcesPath, app.getAppPath()],
    pickFolder: async () => {
      const win = options.window();
      const request: Electron.OpenDialogOptions = { title: 'Elige la carpeta de datos', properties: ['openDirectory', 'createDirectory'] };
      const picked = win === null ? await dialog.showOpenDialog(request) : await dialog.showOpenDialog(win, request);
      return picked.canceled ? null : (picked.filePaths[0] ?? null);
    },
    confirm: async ({ message, detail, accept }: DataFolderQuestion) => (await messageBox({
      type: 'warning', title: PRODUCT_NAME, message, detail, buttons: ['Cancelar', accept], defaultId: 0, cancelId: 0, noLink: true,
    })).response === 1,
    inform: (message, detail) => {
      void messageBox({ type: 'info', title: PRODUCT_NAME, message, detail, buttons: ['Aceptar'], noLink: true });
    },
    blocker: async () => {
      const target = options.orchestrator();
      if (target === null) return 'Studio todavía no ha arrancado. Reintenta en unos segundos.';
      return readMoveBlocker({ ...target, fetch: (url, init) => fetch(url, init), onError: (error) => options.log(`[data] ${error}\n`) });
    },
    pauseServices: async () => {
      if (!await options.stopServices()) throw new Error('No se han podido detener los servicios de Studio.');
      const strays = await findStrayWorkers({ roots: options.workerRoots, onError: (error) => options.log(`[data] ${error}\n`) });
      if (strays.length > 0) {
        throw new Error(`Siguen abiertos procesos de Studio: ${strays.map((worker) => worker.image).join(', ')}.`);
      }
    },
    resumeServices: options.resumeServices,
    progress: (progress: MoveProgress) => {
      const percent = progress.totalBytes === 0 ? 100 : Math.min(100, Math.floor(progress.doneBytes * 100 / progress.totalBytes));
      const label = progress.phase === 'copy' ? options.copy.moving : options.copy.verifying;
      const text = `${label} ${percent} % (${formatBytes(progress.totalBytes / 2)})`;
      options.window()?.setProgressBar(percent / 100);
      if (text === shown) return;
      shown = text;
      options.status(text);
    },
    moveStarted: () => markLibraryMove(true),
    moveFinished: () => {
      markLibraryMove(false);
      shown = '';
      options.window()?.setProgressBar(-1);
    },
    log: options.log,
  });
  return controller;
}
