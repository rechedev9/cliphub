import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CaptureFix } from './studio-settings-ipc.ts';

export const SAVED_CS2_FILE = 'cs2-path.txt';

export type CaptureFixResult = { ok: true } | { ok: false; error: 'not-cs2' | 'open-steam' | 'failed' };

export interface CaptureFixHost {
  savedCS2File: string;
  pickCS2: () => Promise<string | null>;
  openSteam: () => Promise<void>;
  restart: () => Promise<void>;
  logLine: (line: string) => void;
}

function isCS2Executable(file: string): boolean {
  return path.basename(file).toLowerCase() === 'cs2.exe' && fs.existsSync(file);
}

export function savedCS2Environment(savedCS2File: string, env: NodeJS.ProcessEnv): { ZV_CS2_PATH?: string } {
  if (env.ZV_CS2_PATH && isCS2Executable(env.ZV_CS2_PATH)) return {};
  try {
    const saved = fs.readFileSync(savedCS2File, 'utf8').trim();
    return isCS2Executable(saved) ? { ZV_CS2_PATH: saved } : {};
  } catch {
    return {};
  }
}

export async function runCaptureFix(fix: CaptureFix, host: CaptureFixHost): Promise<CaptureFixResult> {
  try {
    if (fix === 'open-steam') {
      await host.openSteam();
      return { ok: true };
    }
    if (fix === 'locate-cs2') {
      const picked = await host.pickCS2();
      if (picked === null) return { ok: true };
      if (!isCS2Executable(picked)) return { ok: false, error: 'not-cs2' };
      fs.writeFileSync(host.savedCS2File, picked);
    }
    await host.restart();
    return { ok: true };
  } catch (error) {
    host.logLine(`[capture] fix ${fix} failed: ${String(error)}\n`);
    return { ok: false, error: fix === 'open-steam' ? 'open-steam' : 'failed' };
  }
}
