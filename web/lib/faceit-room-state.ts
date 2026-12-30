const UNFINISHED_MESSAGE = 'La partida aún no ha terminado y todavía no tiene demo. Vuelve cuando acabe.';
const UNFINISHED = new Set(['SCHEDULED', 'CHECK_IN', 'CAPTAIN_PICK', 'VOTING', 'CONFIGURING', 'SUBSTITUTION', 'READY', 'ONGOING', 'LIVE']);
const NO_DEMO_MESSAGES: Readonly<Record<string, string>> = {
  CANCELLED: 'La partida se canceló y no tiene demo.',
  ABORTED: 'La partida se abortó y no tiene demo.',
};

export function faceitNoDemoMessage(status: string | undefined): string | null {
  const normalized = (status ?? '').toUpperCase();
  if (UNFINISHED.has(normalized)) return UNFINISHED_MESSAGE;
  return NO_DEMO_MESSAGES[normalized] ?? null;
}

export function faceitRoomHref(roomId: string): string {
  return `/partidas/faceit/${encodeURIComponent(roomId)}`;
}
