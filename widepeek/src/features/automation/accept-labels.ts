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

export class DialogEpisodeTracker {
  private seq = 0;
  private present = false;

  private readonly prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  observe(isPresent: boolean): string | null {
    if (!isPresent) {
      this.present = false;
      return null;
    }
    if (!this.present) {
      this.present = true;
      this.seq += 1;
    }
    return `${this.prefix}:${this.seq}`;
  }
}
