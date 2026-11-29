export const FEEDBACK_BASE_URL = 'https://github.com/rechedev9/cliphub/issues/new';

export function buildSteamProfileUrl(steamId64: string): string | null {
  const cleaned = steamId64.trim();
  if (!/^\d{17}$/.test(cleaned)) {
    return null;
  }
  return `https://steamcommunity.com/profiles/${cleaned}`;
}

export function buildFeedbackUrl(version: string, browserLabel: string): string {
  const title = `[Widepeek v${version}] Feedback / Bug Report`;
  const body = [
    '## Environment',
    `- Widepeek version: ${version}`,
    `- Browser: ${browserLabel}`,
    '',
    '## What happened / Suggestion',
    '',
    '## Steps to reproduce (if bug)',
    '1. ',
    '2. ',
  ].join('\n');

  const params = new URLSearchParams({
    title,
    body,
    labels: 'widepeek',
  });
  return `${FEEDBACK_BASE_URL}?${params.toString()}`;
}

export function detectBrowserLabel(userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''): string {
  if (userAgent.includes('Firefox/')) {
    return 'Firefox';
  }
  if (userAgent.includes('Edg/')) {
    return 'Edge';
  }
  if (userAgent.includes('OPR/')) {
    return 'Opera';
  }
  if (userAgent.includes('Chrome/')) {
    return 'Chrome / Chromium';
  }
  return 'Unknown Browser';
}
