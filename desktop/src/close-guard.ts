import type { RunningWork } from './studio-work';

export interface CloseGuardHost {
  quitting(): boolean;
  runningWork(): Promise<RunningWork | null>;
  confirm(work: RunningWork): Promise<boolean>;
  closeWindow(): void;
}

export interface CloseEvent {
  preventDefault(): void;
}

export function createCloseGuard(host: CloseGuardHost): (event: CloseEvent) => void {
  let allowed = false;
  let deciding = false;
  const decide = async (): Promise<void> => {
    const work = await host.runningWork();
    if (work !== null && !(await host.confirm(work))) return;
    allowed = true;
    host.closeWindow();
  };
  return (event) => {
    if (allowed || host.quitting()) return;
    event.preventDefault();
    if (deciding) return;
    deciding = true;
    void decide().finally(() => {
      deciding = false;
    });
  };
}
