import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { EditionApiError } from './edition-fetch.ts';
import { fetchCapturePreflight, projectCapturePreflight } from './capture-preflight.ts';

const realFetch = globalThis.fetch;
const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
});

test('projectCapturePreflight keeps safe fields and drops invalid payloads', () => {
  assert.equal(projectCapturePreflight(null), null);
  assert.equal(projectCapturePreflight({ status: 'bogus' }), null);

  const projected = projectCapturePreflight({
    status: 'warning',
    can_launch_capture: true,
    checked_at: '2026-12-08T18:00:00Z',
    cs2: {
      configured: true,
      accessible: true,
      running: false,
      updated_since_boot: false,
      installed_build: { patch_version: '1.41.9.3', build_id: '25815307' },
    },
    steam: { supported: true, running: true },
    hlae: { configured: true, accessible: true, hook_dll_present: true, version: '2.193.2' },
    encoder: { ready: true, selected_encoder: 'nvenc-h264', hardware_accelerated: true, ffmpeg_available: true },
    disk: { known: true, free_bytes: 10000000000, required_bytes: 2147483648, low: false },
    demo_compatibility: {
      job_id: '11111111-1111-1111-1111-111111111111',
      checked: true,
      mismatch: true,
      demo_patch_version: 14182,
      installed_patch_version: '1.41.9.3',
    },
    findings: [
      {
        code: 'cs2_build_mismatch',
        severity: 'warning',
        title: 'La demo es de otra versión de CS2',
        message: 'Aviso no bloqueante',
      },
    ],
  });

  assert.ok(projected);
  assert.equal(projected.status, 'warning');
  assert.equal(projected.can_launch_capture, true);
  assert.equal(projected.demo_compatibility?.mismatch, true);
  assert.equal(projected.findings.length, 1);
  assert.equal(projected.findings[0]?.code, 'cs2_build_mismatch');
});

test('fetchCapturePreflight is refused in the web edition and forwards job_id in desktop', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  await assert.rejects(fetchCapturePreflight(), EditionApiError);

  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  let seenUrl = '';
  globalThis.fetch = async (input) => {
    seenUrl = String(input);
    return new Response(
      JSON.stringify({
        status: 'ready',
        can_launch_capture: true,
        checked_at: '2026-12-08T18:00:00Z',
        cs2: { configured: true, accessible: true, running: false, updated_since_boot: false },
        steam: { supported: true, running: true },
        hlae: { configured: true, accessible: true, hook_dll_present: true },
        encoder: { ready: true, selected_encoder: 'libx264', hardware_accelerated: false, ffmpeg_available: true },
        disk: { known: true, free_bytes: 20000000000, required_bytes: 2147483648, low: false },
        findings: [],
      }),
    );
  };

  const report = await fetchCapturePreflight({ jobId: '11111111-1111-1111-1111-111111111111' });
  assert.equal(seenUrl, '/api/capture/preflight?job_id=11111111-1111-1111-1111-111111111111');
  assert.equal(report.status, 'ready');
});
