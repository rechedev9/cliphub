import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SYSTEM_SID = 'S-1-5-18';
const ADMINISTRATORS_SID = 'S-1-5-32-544';
let userSid: string | null = null;

export function restrictToThisUser(folder: string): void {
  if (process.platform !== 'win32') {
    fs.chmodSync(folder, 0o700);
    return;
  }
  const grants = [currentUserSid(), SYSTEM_SID, ADMINISTRATORS_SID].map((sid) => `*${sid}:(OI)(CI)F`);
  runSystemTool('icacls.exe', [folder, '/reset']);
  runSystemTool('icacls.exe', [folder, '/inheritance:r', '/grant:r', ...grants]);
}

export function canRestrictIn(folder: string): boolean {
  const probe = fs.mkdtempSync(path.join(folder, '.cliphub-access-'));
  try {
    restrictToThisUser(probe);
    return true;
  } catch {
    return false;
  } finally {
    fs.rmdirSync(probe);
  }
}

function currentUserSid(): string {
  if (userSid !== null) return userSid;
  const found = /S-1-[0-9-]+/.exec(runSystemTool('whoami.exe', ['/user', '/fo', 'csv', '/nh']));
  if (found === null) throw new Error(`No se ha podido identificar la cuenta de ${os.userInfo().username}.`);
  userSid = found[0];
  return userSid;
}

function runSystemTool(tool: string, args: readonly string[]): string {
  const executable = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', tool);
  const run = spawnSync(executable, args, { encoding: 'utf8', windowsHide: true });
  if (run.error !== undefined) throw run.error;
  if (run.status !== 0) throw new Error(`${tool} ha fallado (${run.status}): ${run.stderr.trim()}`);
  return run.stdout;
}
