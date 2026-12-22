import * as fs from 'node:fs';
import type { TelemetryErrorInput } from './telemetry-client.ts';

const REPORTS = {
  music_provision_failed: { name: 'music.provision_failed', log: '[music] provision failed: ' },
  agent_session_write_failed: { name: 'agent.session_write_failed', log: '[agent] could not publish the session: ' },
  mcp_copy_failed: { name: 'agent.mcp_copy_failed', log: '[agent] ' },
} as const;

type BootIssueCode = keyof typeof REPORTS;

export interface BootFailuresOptions {
  issuesFile: string;
  logLine: (text: string) => void;
  recordError: (input: TelemetryErrorInput) => void;
}

export interface BootFailures {
  reset: () => void;
  musicProvisionFailed: (err: unknown, aborted: boolean) => void;
  agentSessionFailed: (err: unknown) => void;
  agentSessionPublished: () => void;
  mcpCopySynced: (problem: string | null) => void;
}

export function createBootFailures({ issuesFile, logLine, recordError }: BootFailuresOptions): BootFailures {
  const issues = new Map<BootIssueCode, string>();

  function save(): void {
    try {
      if (issues.size === 0) {
        fs.rmSync(issuesFile, { force: true });
        return;
      }
      const document = { version: 1, issues: Array.from(issues, ([code, message]) => ({ code, message })) };
      fs.writeFileSync(issuesFile, `${JSON.stringify(document)}\n`, { mode: 0o600 });
    } catch (error) {
      logLine(`[boot] could not save the boot issues: ${String(error)}\n`);
    }
  }

  function report(code: BootIssueCode, err: unknown): void {
    const { name, log } = REPORTS[code];
    logLine(`${log}${String(err)}\n`);
    recordError({ component: 'electron', name, stage: 'boot', class: code, message: err });
    issues.set(code, String(err));
    save();
  }

  function clear(code: BootIssueCode): void {
    if (issues.delete(code)) save();
  }

  return {
    reset: () => {
      issues.clear();
      save();
    },
    musicProvisionFailed: (err, aborted) => {
      if (!aborted) report('music_provision_failed', err);
    },
    agentSessionFailed: (err) => report('agent_session_write_failed', err),
    agentSessionPublished: () => clear('agent_session_write_failed'),
    mcpCopySynced: (problem) => {
      if (problem === null) clear('mcp_copy_failed');
      else report('mcp_copy_failed', problem);
    },
  };
}
