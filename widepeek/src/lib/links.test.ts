import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  FEEDBACK_BASE_URL,
  buildFeedbackUrl,
  buildSteamProfileUrl,
  detectBrowserLabel,
} from './links.ts';

test('buildSteamProfileUrl validates 17-digit SteamID64 values', () => {
  assert.equal(
    buildSteamProfileUrl(' 76561198012345678 '),
    'https://steamcommunity.com/profiles/76561198012345678',
  );
  assert.equal(buildSteamProfileUrl('7656119801234567'), null);
  assert.equal(buildSteamProfileUrl('765611980123456789'), null);
  assert.equal(buildSteamProfileUrl('7656119801234567a'), null);
  assert.equal(buildSteamProfileUrl(''), null);
});

test('buildFeedbackUrl builds a GitHub issue URL with version and browser metadata', () => {
  const url = new URL(buildFeedbackUrl('0.1.0', 'Firefox'));
  assert.equal(`${url.origin}${url.pathname}`, FEEDBACK_BASE_URL);
  assert.equal(url.searchParams.get('title'), '[Widepeek v0.1.0] Feedback / Bug Report');
  assert.equal(url.searchParams.get('labels'), 'widepeek');
  const body = url.searchParams.get('body') ?? '';
  assert.match(body, /- Widepeek version: 0\.1\.0/);
  assert.match(body, /- Browser: Firefox/);
});

test('detectBrowserLabel classifies common user agents', () => {
  assert.equal(
    detectBrowserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'),
    'Firefox',
  );
  assert.equal(
    detectBrowserLabel('Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0'),
    'Edge',
  );
  assert.equal(
    detectBrowserLabel('Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36 OPR/114.0.0.0'),
    'Opera',
  );
  assert.equal(
    detectBrowserLabel('Mozilla/5.0 Chrome/130.0.0.0 Safari/537.36'),
    'Chrome / Chromium',
  );
  assert.equal(detectBrowserLabel('CustomAgent/1.0'), 'Unknown Browser');
  assert.equal(detectBrowserLabel(''), 'Unknown Browser');
});
