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
    return process.platform !== 'win32' || isOnlyForThisUser(accessOf(probe));
  } catch {
    return false;
  } finally {
    fs.rmdirSync(probe);
  }
}

export function isOnlyForThisUser(access: string): boolean {
  const accounts = [...access.matchAll(/\([^()]*;([^;()]+)\)/g)].map((entry) => entry[1]);
  return /^D:[A-Z]*P/.test(access) && accounts.length === 3 && accounts.includes('SY') && accounts.includes('BA');
}

function accessOf(folder: string): string {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-access-'));
  try {
    const saved = path.join(temp, 'access.txt');
    runSystemTool('icacls.exe', [folder, '/save', saved]);
    return fs.readFileSync(saved, 'utf16le').split(/\r?\n/)[1] ?? '';
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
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
