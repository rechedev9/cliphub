type RunningWork = 'capture' | 'render' | 'download';

export interface StudioRestartHost {
  runningWork(): Promise<RunningWork | null>;
  confirm(work: RunningWork): Promise<boolean>;
  relaunch(): void;
}

export async function confirmStudioRestart(host: StudioRestartHost): Promise<boolean> {
  const work = await host.runningWork();
  if (work !== null && !(await host.confirm(work))) return false;
  host.relaunch();
  return true;
}
