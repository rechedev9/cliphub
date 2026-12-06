export type CountryFlagState =
  | { kind: 'none' }
  | { kind: 'fallback'; code: string; label: string }
  | { kind: 'image'; code: string; label: string; src: string };

export function normalizeCountryCode(code: string | undefined): string {
  return code?.trim().toLowerCase() ?? '';
}

export function resolveCountryFlag(code: string | undefined, failedCode: string | null): CountryFlagState {
  const normalized = normalizeCountryCode(code);
  if (normalized === '') return { kind: 'none' };
  const label = normalized.toUpperCase();
  if (!/^[a-z]{2}$/.test(normalized)) {
    return /^[a-z0-9]{2,3}$/.test(normalized)
      ? { kind: 'fallback', code: normalized, label }
      : { kind: 'none' };
  }
  if (failedCode === normalized) {
    return { kind: 'fallback', code: normalized, label };
  }
  return {
    kind: 'image',
    code: normalized,
    label,
    src: `/api/faceit/flags/${normalized}`,
  };
}
