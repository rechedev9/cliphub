import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  assertUsableFolder, canRestrictLibrary, copyLibrary, currentDataFolder, deleteOriginalCopy, folderAfterOpeningAnother, folderBytes,
  formatBytes, isKeptLibrary, isWithin, libraryFolderIn, linkDataFolder, newLibraryFolder, openOtherLibrary, originalLibrary, planMove, readDataLocation, startEmptyLibrary, switchDataFolder, useOriginalCopy,
  type DataPaths, type MovePlan, type MoveProgress,
} from './data-folder.ts';

export interface DataFolderQuestion {
  message: string;
  detail: string;
  accept: string;
}

export interface DataFolderHost {
  paths: DataPaths;
  forbidden: readonly string[];
  pickFolder(): Promise<string | null>;
  confirm(question: DataFolderQuestion): Promise<boolean>;
  inform(message: string, detail: string): void;
  blocker(): Promise<string | null>;
  pauseServices(): Promise<void>;
  resumeServices(): void;
  progress(progress: MoveProgress): void;
  moveStarted(): void;
  moveFinished(): void;
  log(line: string): void;
}

export interface DataFolderStatus {
  ok: true;
  folder: string;
  sizeBytes: number;
  original: { folder: string; sizeBytes: number } | null;
}

const UNRESTRICTED = '\n\nEste disco no permite limitar el acceso: otras cuentas de Windows de este PC podrán leer la biblioteca, con tus claves de Steam y ClipMind.';

export type DataFolderReply = { ok: true } | { ok: false; error: string };

export class DataFolderController {
  private readonly host: DataFolderHost;
  private busy = false;
  private readonly aborter = new AbortController();

  constructor(host: DataFolderHost) {
    this.host = host;
  }

  moving(): boolean {
    return this.busy;
  }

  abort(): void {
    this.aborter.abort(new Error('Studio se está cerrando.'));
  }

  async status(): Promise<DataFolderStatus | DataFolderReply> {
    return this.answer(async () => {
      const folder = currentDataFolder(this.host.paths.dataDir);
      const original = readDataLocation(this.host.paths.locationFile).original;
      return {
        ok: true,
        folder,
        sizeBytes: await folderBytes(folder),
        original: original !== null && fs.existsSync(original)
          ? { folder: original, sizeBytes: await folderBytes(original) }
          : null,
      };
    });
  }

  async choose(): Promise<DataFolderReply> {
    return this.exclusively(async () => {
      await this.refuseWhileBusy();
      const chosen = await this.host.pickFolder();
      if (chosen === null) return false;
      const existing = this.otherLibraryIn(chosen);
      if (existing !== null) return this.offerExisting(existing);
      const plan = await planMove({ paths: this.host.paths, chosen, forbidden: this.host.forbidden });
      const pending = readDataLocation(this.host.paths.locationFile).original;
      const kept = pending === null ? '' : `\n\nLa copia anterior en ${pending} se quedará en el disco.`;
      const accepted = await this.host.confirm({
        message: `¿Mover la biblioteca a ${plan.target}?`,
        detail: `Se copiarán ${formatBytes(plan.bytes)} (quedan ${formatBytes(plan.freeBytes)} libres). Studio no se puede usar mientras copia. La carpeta actual se conserva hasta que la borres.${kept}${plan.restricted ? '' : UNRESTRICTED}`,
        accept: 'Mover',
      });
      if (!accepted) return false;
      await this.refuseWhileBusy();
      this.host.moveStarted();
      setImmediate(() => void this.move(plan));
      return true;
    });
  }

  async deleteOriginal(): Promise<DataFolderReply> {
    return this.exclusively(async () => {
      const original = readDataLocation(this.host.paths.locationFile).original;
      if (original === null) throw new Error('No queda ninguna copia original.');
      const accepted = await this.host.confirm({
        message: '¿Borrar la copia original de la biblioteca?',
        detail: `Se borrará ${original}. La biblioteca en uso no se toca. No se puede deshacer.`,
        accept: 'Borrar',
      });
      if (!accepted) return false;
      const { leftFiles } = deleteOriginalCopy(this.host.paths);
      if (leftFiles > 0) {
        this.host.inform('Copia original borrada', `En ${original} quedan ${leftFiles} archivos que Studio no copió o que han cambiado.`);
      }
      return false;
    });
  }

  async chooseForMissingDisk(): Promise<boolean> {
    let linked = false;
    const reply = await this.exclusively(async () => {
      const chosen = await this.host.pickFolder();
      if (chosen === null) return false;
      assertUsableFolder(this.host.paths, chosen);
      const existing = libraryFolderIn(chosen);
      if (existing !== null) {
        this.reportSetAside(linkDataFolder(this.host.paths, existing));
        linked = true;
        return false;
      }
      const target = newLibraryFolder(chosen);
      if (this.host.forbidden.some((folder) => isWithin(folder, target))) throw new Error('Elige una carpeta fuera de Studio.');
      const accepted = await this.host.confirm({
        message: 'Esa carpeta no contiene una biblioteca de Studio',
        detail: `¿Empezar una biblioteca vacía en ${target}? Tus partidas y vídeos seguirán en la otra carpeta.${canRestrictLibrary(target) ? '' : UNRESTRICTED}`,
        accept: 'Empezar vacía',
      });
      if (!accepted) return false;
      this.reportSetAside(startEmptyLibrary(this.host.paths, target));
      linked = true;
      return false;
    });
    if (!reply.ok) this.host.inform('No se ha podido usar esa carpeta', reply.error);
    return linked;
  }

  async useOriginalForMissingDisk(): Promise<boolean> {
    let linked = false;
    const reply = await this.exclusively(async () => {
      const original = originalLibrary(this.host.paths);
      if (original === null) throw new Error('No queda ninguna copia original.');
      const accepted = await this.host.confirm({
        message: '¿Volver a la copia original de la biblioteca?',
        detail: `Studio usará la copia que quedó en ${original}. Lo que hayas añadido después de moverla no está en esa copia. La carpeta que falta no se toca.`,
        accept: 'Usar la copia original',
      });
      if (!accepted) return false;
      this.reportSetAside(useOriginalCopy(this.host.paths));
      linked = true;
      return false;
    });
    if (!reply.ok) this.host.inform('No se ha podido usar la copia original', reply.error);
    return linked;
  }

  reportSetAside(folder: string | null): void {
    if (folder === null) return;
    this.host.log(`[data] files found in place of the library link were kept in ${folder}\n`);
    this.host.inform('Archivos apartados', `Studio encontró archivos sueltos donde va la biblioteca y los ha guardado en ${folder}.`);
  }

  private otherLibraryIn(chosen: string): string | null {
    const { dataDir } = this.host.paths;
    const existing = libraryFolderIn(chosen);
    const current = currentDataFolder(dataDir);
    if (existing === null || path.relative(current, existing) === '') return null;
    if (isKeptLibrary(this.host.paths, existing)) return existing;
    return this.host.forbidden.some((folder) => isWithin(folder, existing)) ? null : existing;
  }

  private async offerExisting(existing: string): Promise<boolean> {
    assertUsableFolder(this.host.paths, existing);
    const accepted = await this.host.confirm({
      message: `¿Usar la biblioteca de ${existing}?`,
      detail: `Esa carpeta ya contiene una biblioteca de Studio. Studio la abrirá sin copiar nada, y la biblioteca actual se quedará en ${folderAfterOpeningAnother(this.host.paths)}.`,
      accept: 'Usar esa biblioteca',
    });
    if (!accepted) return false;
    await this.refuseWhileBusy();
    this.host.moveStarted();
    setImmediate(() => void this.openExisting(existing));
    return true;
  }

  private async openExisting(existing: string): Promise<void> {
    let failure: string | null = null;
    try {
      await this.host.pauseServices();
      this.aborter.signal.throwIfAborted();
      await openOtherLibrary(this.host.paths, existing);
      this.host.log('[data] switched to an existing library\n');
    } catch (error) {
      failure = messageOf(error);
      this.host.log(`[data] switch failed: ${String(error)}\n`);
    }
    this.busy = false;
    this.host.moveFinished();
    if (this.aborter.signal.aborted) return;
    this.host.resumeServices();
    if (failure === null) this.host.inform('Biblioteca cambiada', `Studio usa ahora ${existing}.`);
    else this.host.inform('No se ha podido cambiar de biblioteca', failure);
  }

  private async move(plan: MovePlan): Promise<void> {
    const { signal } = this.aborter;
    let failure: string | null = null;
    try {
      this.host.log(`[data] moving the library (${plan.bytes} bytes)\n`);
      await this.host.pauseServices();
      const copied = await copyLibrary({ plan, signal, onProgress: (progress) => this.host.progress(progress) });
      signal.throwIfAborted();
      const deferred = await switchDataFolder(this.host.paths, plan, copied);
      if (deferred !== null) this.host.log(`[data] the switch is done and is recorded on the next start: ${deferred}\n`);
      this.host.log('[data] library moved\n');
    } catch (error) {
      failure = messageOf(error);
      this.host.log(`[data] move failed: ${String(error)}\n`);
    }
    this.busy = false;
    this.host.moveFinished();
    if (signal.aborted) return;
    this.host.resumeServices();
    if (failure === null) {
      this.host.inform('Biblioteca movida', `Ahora está en ${plan.target}. La copia original se conserva: bórrala en Ajustes, Carpeta de datos, cuando compruebes que todo está bien.`);
    } else {
      this.host.inform('No se ha podido mover la biblioteca', `${failure}\n\nStudio sigue usando la carpeta original.`);
    }
  }

  private async refuseWhileBusy(): Promise<void> {
    const blocker = await this.host.blocker();
    if (blocker !== null) throw new Error(blocker);
  }

  private async exclusively(run: () => Promise<boolean>): Promise<DataFolderReply> {
    if (this.busy) return { ok: false, error: 'Ya hay un cambio de carpeta en marcha.' };
    this.busy = true;
    let keepBusy = false;
    const reply = await this.answer<DataFolderReply>(async () => {
      keepBusy = await run();
      return { ok: true };
    });
    this.busy = keepBusy;
    return reply;
  }

  private async answer<T>(run: () => Promise<T>): Promise<T | { ok: false; error: string }> {
    try {
      return await run();
    } catch (error) {
      this.host.log(`[data] ${String(error)}\n`);
      return { ok: false, error: messageOf(error) };
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
