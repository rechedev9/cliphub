import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { OrchestratorTarget } from './studio-work.ts';

const NOTIFIER_STATE_SCHEMA_VERSION = 1;
const MAX_SEEN_IDS = 300;

export interface AutopilotMatchSummary {
  id: string;
  source: string;
  map?: string;
  player_name?: string;
  status: string;
}

export interface AutopilotNotificationPayload {
  title: string;
  body: string;
  onClick: () => void;
}

export interface NotifierFetchInit {
  method?: string;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export type NotifierFetch = (url: string, init: NotifierFetchInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface AutopilotNotifierHost {
  stateFilePath: string;
  orchestrator: () => OrchestratorTarget | null;
  notificationsEnabled: () => boolean;
  showNotification: (payload: AutopilotNotificationPayload) => void;
  openInicio: () => void;
  fetch?: NotifierFetch;
  now?: () => Date;
  pollIntervalMs?: number;
  log?: (text: string) => void;
}

interface StoredNotifierState {
  schemaVersion: typeof NOTIFIER_STATE_SCHEMA_VERSION;
  lastNotifiedDay: string;
  seenMatchIds: string[];
}

export function localDayKey(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildGroupedNotificationCopy(matches: readonly AutopilotMatchSummary[]): { title: string; body: string } {
  const count = matches.length;
  const title = count === 1 ? '1 partida nueva detectada' : `${count} partidas nuevas detectadas`;
  const first = matches[0];
  const label = formatMatchSnippet(first);
  if (count === 1) {
    return {
      title,
      body: label ? `${label} · Pulsa para revisar en Inicio.` : 'Pulsa para revisar la partida en Inicio.',
    };
  }
  const extra = count - 1;
  return {
    title,
    body: label
      ? `${label} y ${extra} más · Pulsa para revisar en Inicio.`
      : 'Pulsa para revisar tus partidas nuevas en Inicio.',
  };
}

function formatMatchSnippet(match: AutopilotMatchSummary | undefined): string {
  if (!match) return '';
  const parts: string[] = [];
  if (match.map && match.map.trim() !== '') {
    parts.push(match.map.trim().replace(/^de_/, ''));
  }
  if (match.player_name && match.player_name.trim() !== '') {
    parts.push(match.player_name.trim());
  }
  if (parts.length === 0) {
    parts.push(match.source === 'faceit' ? 'FACEIT' : 'Steam');
  }
  return parts.join(' · ');
}

export class AutopilotNotifier {
  private readonly host: AutopilotNotifierHost;
  private readonly fetchImpl: NotifierFetch;
  private readonly now: () => Date;
  private readonly pollIntervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private state: StoredNotifierState;

  constructor(host: AutopilotNotifierHost) {
    this.host = host;
    this.fetchImpl = host.fetch ?? ((url, init) => fetch(url, init));
    this.now = host.now ?? (() => new Date());
    this.pollIntervalMs = host.pollIntervalMs ?? 5 * 60 * 1000;
    this.state = this.loadState();
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, this.pollIntervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  async pollOnce(): Promise<boolean> {
    if (this.polling || !this.host.notificationsEnabled()) return false;
    const target = this.host.orchestrator();
    if (target === null) return false;
    this.polling = true;
    try {
      const response = await this.fetchImpl(`${target.orchestratorUrl}/api/autopilot/matches?status=new`, {
        headers: { 'X-ClipHub-Token': target.token },
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return false;
      const body: unknown = await response.json();
      const matches = parseNewMatches(body);
      return this.notifyMatchesIfDue(matches);
    } catch (err) {
      this.host.log?.(`[autopilot-notifier] poll failed: ${String(err)}\n`);
      return false;
    } finally {
      this.polling = false;
    }
  }

  async triggerScanAndNotify(): Promise<void> {
    const target = this.host.orchestrator();
    if (target === null) return;
    try {
      const response = await this.fetchImpl(`${target.orchestratorUrl}/api/autopilot/scan`, {
        method: 'POST',
        headers: { 'X-ClipHub-Token': target.token, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) return;
      const body: unknown = await response.json();
      const matches = parseNewMatches(body);
      if (this.host.notificationsEnabled()) {
        this.notifyMatchesIfDue(matches);
      }
    } catch (err) {
      this.host.log?.(`[autopilot-notifier] manual scan failed: ${String(err)}\n`);
    }
  }

  private notifyMatchesIfDue(newMatches: readonly AutopilotMatchSummary[]): boolean {
    if (newMatches.length === 0) return false;
    const seen = new Set(this.state.seenMatchIds);
    const unseen = newMatches.filter((m) => !seen.has(m.id));
    if (unseen.length === 0) return false;

    const today = localDayKey(this.now());
    if (this.state.lastNotifiedDay === today) {
      return false;
    }

    const copy = buildGroupedNotificationCopy(unseen);
    this.state = {
      schemaVersion: NOTIFIER_STATE_SCHEMA_VERSION,
      lastNotifiedDay: today,
      seenMatchIds: [...this.state.seenMatchIds, ...unseen.map((m) => m.id)].slice(-MAX_SEEN_IDS),
    };
    this.saveState(this.state);
    this.host.showNotification({
      title: copy.title,
      body: copy.body,
      onClick: () => this.host.openInicio(),
    });
    return true;
  }

  private loadState(): StoredNotifierState {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(this.host.stateFilePath, 'utf8'));
      if (isStoredNotifierState(parsed)) return parsed;
    } catch {
    }
    return {
      schemaVersion: NOTIFIER_STATE_SCHEMA_VERSION,
      lastNotifiedDay: '',
      seenMatchIds: [],
    };
  }

  private saveState(state: StoredNotifierState): void {
    try {
      fs.mkdirSync(path.dirname(this.host.stateFilePath), { recursive: true, mode: 0o700 });
      const tmp = `${this.host.stateFilePath}.${process.pid}.${randomUUID()}.tmp`;
      fs.writeFileSync(tmp, `${JSON.stringify(state)}\n`, { encoding: 'utf8', mode: 0o600 });
      try {
        fs.renameSync(tmp, this.host.stateFilePath);
      } catch (err) {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
        }
        throw err;
      }
    } catch {
    }
  }
}

function parseNewMatches(body: unknown): AutopilotMatchSummary[] {
  if (typeof body !== 'object' || body === null) return [];
  const rawMatches: unknown = Reflect.get(body, 'matches');
  if (!Array.isArray(rawMatches)) return [];
  const out: AutopilotMatchSummary[] = [];
  for (const item of rawMatches) {
    if (typeof item !== 'object' || item === null) continue;
    const id = Reflect.get(item, 'id');
    const source = Reflect.get(item, 'source');
    const status = Reflect.get(item, 'status');
    const map = Reflect.get(item, 'map');
    const playerName = Reflect.get(item, 'player_name');
    if (typeof id !== 'string' || typeof source !== 'string' || status !== 'new') continue;
    out.push({
      id,
      source,
      status,
      map: typeof map === 'string' ? map : undefined,
      player_name: typeof playerName === 'string' ? playerName : undefined,
    });
  }
  return out;
}

function isStoredNotifierState(value: unknown): value is StoredNotifierState {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const seen: unknown = Reflect.get(value, 'seenMatchIds');
  return Reflect.get(value, 'schemaVersion') === NOTIFIER_STATE_SCHEMA_VERSION
    && typeof Reflect.get(value, 'lastNotifiedDay') === 'string'
    && Array.isArray(seen)
    && seen.every((item) => typeof item === 'string');
}
