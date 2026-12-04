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
    .replace(/\d+\s*(?:seconds?|secs?|s)\b/g, ' ')
    .replace(/[\d:()[\]/.,!?¿¡…·|•-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MATCH_READY_CONTEXT_RE =
  /\b(match\s+found|match\s+ready|match\s+is\s+ready|ready\s+up|accept\s+match|partida\s+encontrada|aceptar\s+partida|players?\s+ready)\b/i;

const PARTY_INVITE_SIGNAL_RE =
  /\b(party\s+invite|invited\s+you\s+to\s+(?:join\s+)?(?:their\s+|a\s+)?party|join\s+party|invitación\s+(?:a|de)\s+grupo|te\s+invit[oó]\s+a\s+(?:unirse\s+a\s+)?(?:su\s+|un\s+)?grupo)\b/i;

function textOutsideButton(containerText: string, buttonText: string): string {
  const container = containerText.toLowerCase();
  const button = buttonText.trim().toLowerCase();
  if (button.length === 0) {
    return container;
  }
  const at = container.lastIndexOf(button);
  return at === -1 ? container : `${container.slice(0, at)} ${container.slice(at + button.length)}`;
}

export function hasMatchReadyContext(dialogText: string, buttonText: string): boolean {
  return MATCH_READY_CONTEXT_RE.test(textOutsideButton(dialogText, buttonText));
}

export function hasPartyInviteSignal(containerText: string, buttonText: string): boolean {
  return PARTY_INVITE_SIGNAL_RE.test(textOutsideButton(containerText, buttonText));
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
  private heldUntil: number | null = null;
  private readonly prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  observe(isPresent: boolean, nowMs: number): string | null {
    if (this.heldUntil !== null && nowMs >= this.heldUntil) {
      this.heldUntil = null;
    }
    if (this.heldUntil !== null) {
      if (isPresent) {
        this.absentSince = null;
      } else if (this.active && this.absentSince === null) {
        this.absentSince = nowMs;
      }
      return null;
    }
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

  hold(untilMs: number): void {
    this.heldUntil = untilMs;
  }

  end(): void {
    this.active = false;
    this.absentSince = null;
  }
}
