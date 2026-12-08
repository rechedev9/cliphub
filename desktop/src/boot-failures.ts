import type { TelemetryErrorInput } from './telemetry-client.ts';

export interface BootFailureReporter {
  logLine: (text: string) => void;
  recordError: (input: TelemetryErrorInput) => void;
}

export function reportMusicProvisionFailure(
  err: unknown,
  aborted: boolean,
  reporter: BootFailureReporter,
): void {
  if (aborted) return;
  reporter.logLine(`[music] provision failed: ${String(err)}\n`);
  reporter.recordError({
    component: 'electron',
    name: 'music.provision_failed',
    stage: 'boot',
    class: 'music_provision_failed',
    message: err,
  });
}

export function reportAgentSessionWriteFailure(
  err: unknown,
  reporter: BootFailureReporter,
): void {
  reporter.logLine(`[agent] could not publish the session: ${String(err)}\n`);
  reporter.recordError({
    component: 'electron',
    name: 'agent.session_write_failed',
    stage: 'boot',
    class: 'agent_session_write_failed',
    message: err,
  });
}
