import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  FACEIT_DEMO_NOT_IN_DOWNLOADS_CODE,
  importAutopilotMatch,
  parseAutopilotMatch,
  parseAutopilotSettings,
} from './autopilot.ts';
import { SERVICE_UNAVAILABLE_CODE, STEAM_CODES } from './types.ts';

const realFetch = globalThis.fetch;
const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
});

test('parseAutopilotMatch parses steam and faceit matches with proposed moments', () => {
  const match = parseAutopilotMatch({
    id: '11111111-1111-1111-1111-111111111111',
    source: 'faceit',
    external_id: '1-abcd-1234',
    player_name: 's1mple',
    map: 'de_mirage',
    played_at: '2026-12-08T14:00:00Z',
    faceit_room_url: 'https://www.faceit.com/en/cs2/room/1-abcd-1234',
    status: 'imported',
    job_id: '22222222-2222-2222-2222-222222222222',
    job_status: 'parsed',
    proposed_moments: [
      {
        id: 'mom-001',
        segment_id: 'seg-1',
        round: 5,
        score: 0.85,
        personal_score: 0.9,
        weapons: ['ak47'],
        reason_codes: ['multi_kill', 'clutch'],
        events: { kills: 4 },
      },
    ],
    discovered_at: '2026-12-08T14:05:00Z',
  });
  assert.ok(match);
  assert.equal(match.source, 'faceit');
  assert.equal(match.jobStatus, 'parsed');
  assert.equal(match.proposedMoments.length, 1);
  assert.equal(match.proposedMoments[0]?.kills, 4);
});

test('importAutopilotMatch maps 409 steam_credentials_required, faceit_demo_not_in_downloads, and 503', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: STEAM_CODES.credentialsRequired, error: 'login required' }), { status: 409 });
  const steamRes = await importAutopilotMatch('11111111-1111-1111-1111-111111111111');
  assert.equal(steamRes.kind, 'needCredentials');

  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        code: FACEIT_DEMO_NOT_IN_DOWNLOADS_CODE,
        error: 'missing demo',
        room_url: 'https://www.faceit.com/en/cs2/room/1-abc',
      }),
      { status: 409 },
    );
  const faceitRes = await importAutopilotMatch('11111111-1111-1111-1111-111111111111');
  assert.equal(faceitRes.kind, 'faceitDemoMissing');
  if (faceitRes.kind === 'faceitDemoMissing') {
    assert.equal(faceitRes.roomUrl, 'https://www.faceit.com/en/cs2/room/1-abc');
  }

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ code: SERVICE_UNAVAILABLE_CODE, error: 'down' }), { status: 503 });
  const offlineRes = await importAutopilotMatch('11111111-1111-1111-1111-111111111111');
  assert.equal(offlineRes.kind, 'offline');
});

test('parseAutopilotSettings falls back to safe defaults', () => {
  assert.deepEqual(parseAutopilotSettings(null), { enabled: true, scanIntervalMinutes: 15 });
  assert.deepEqual(parseAutopilotSettings({ enabled: false, scan_interval_minutes: 30 }), {
    enabled: false,
    scanIntervalMinutes: 30,
  });
});
