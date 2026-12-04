const READY_UP_LABELS = new Set([
  'accept',
  'accept match',
  'ready',
  'aceptar',
  'aceptar partida',
  'listo',
  'akzeptieren',
  'annehmen',
  'accepter',
  'accetta',
  'aceitar',
  'akceptuj',
  'zaakceptuj',
  'kabul et',
  'принять',
]);

const PARTY_ACCEPT_LABELS = new Set([
  'accept',
  'join',
  'join party',
  'aceptar',
  'unirse',
  'akzeptieren',
  'beitreten',
  'accepter',
  'rejoindre',
  'accetta',
  'aceitar',
  'entrar',
  'dołącz',
  'katıl',
  'принять',
]);

export function normalizeButtonLabel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\d+\s*s\b/g, ' ')
    .replace(/[\d:()[\]/.,!·|•-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isReadyUpLabel(raw: string): boolean {
  return READY_UP_LABELS.has(normalizeButtonLabel(raw));
}

export function isPartyAcceptLabel(raw: string): boolean {
  return PARTY_ACCEPT_LABELS.has(normalizeButtonLabel(raw));
}

export const DIALOG_ABSENCE_GRACE_MS = 1500;

export class DialogEpisodeTracker {
  private seq = 0;
  private active = false;
  private absentSince: number | null = null;
  private readonly prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  observe(isPresent: boolean, nowMs: number): string | null {
    if (!isPresent) {
      if (this.active && this.absentSince === null) {
        this.absentSince = nowMs;
      }
      return null;
    }
    const goneLongEnough = this.absentSince !== null && nowMs - this.absentSince >= DIALOG_ABSENCE_GRACE_MS;
    if (!this.active || goneLongEnough) {
      this.active = true;
      this.seq += 1;
    }
    this.absentSince = null;
    return `${this.prefix}:${this.seq}`;
  }

  end(): void {
    this.active = false;
    this.absentSince = null;
  }
}
