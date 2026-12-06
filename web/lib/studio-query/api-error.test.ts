import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { EditionApiError } from '../api/edition-fetch.ts';
import { FaceitServiceError, FACEIT_CODES } from '../api/faceit.ts';
import { LibraryApiError } from '../api/library.ts';
import { NOT_CONFIGURED_CODE, SERVICE_UNAVAILABLE_CODE, STEAM_CODES } from '../api/types.ts';
import { serverError } from '../human-error.ts';
import {
  isNonRetryableError,
  isStudioApiError,
  normalizeApiError,
  StudioApiError,
  studioFetchJson,
} from './api-error.ts';

const realFetch = globalThis.fetch;
const realEdition = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = realEdition;
});

test('normalizeApiError marks EditionApiError as non-retryable and editionBlocked', () => {
  const err = new EditionApiError('/api/demos/jobs', 'web');
  const normalized = normalizeApiError(err, { edition: 'web' });

  assert.equal(normalized.code, 'edition_blocked');
  assert.equal(normalized.status, null);
  assert.equal(normalized.retryable, false);
  assert.equal(normalized.offline, false);
  assert.equal(normalized.editionBlocked, true);
  assert.match(normalized.message, /SocialPro Studio/);
  assert.equal(isNonRetryableError(err), true);
});

test('normalizeApiError treats TypeError and 503 service_unavailable as offline and retryable', () => {
  const network = normalizeApiError(new TypeError('Failed to fetch'), {
    lead: 'No se pudieron cargar los vídeos.',
    edition: 'desktop',
  });
  assert.equal(network.offline, true);
  assert.equal(network.retryable, true);
  assert.equal(network.code, SERVICE_UNAVAILABLE_CODE);
  assert.match(network.message, /servicio local se ha detenido/i);

  const proxyDown = normalizeApiError(
    serverError('upstream down', { status: 503 }, SERVICE_UNAVAILABLE_CODE),
    { lead: 'No se pudo cargar.', edition: 'desktop' },
  );
  assert.equal(proxyDown.offline, true);
  assert.equal(proxyDown.retryable, true);
  assert.equal(proxyDown.status, 503);
  assert.equal(proxyDown.code, SERVICE_UNAVAILABLE_CODE);
});

test('normalizeApiError keeps 503 not_configured non-offline and non-retryable', () => {
  const err = serverError('Steam not configured', { status: 503 }, NOT_CONFIGURED_CODE);
  const normalized = normalizeApiError(err, { edition: 'desktop' });

  assert.equal(normalized.offline, false);
  assert.equal(normalized.retryable, false);
  assert.equal(normalized.status, 503);
  assert.equal(normalized.code, NOT_CONFIGURED_CODE);
  assert.match(normalized.message, /configurada/i);
});

test('normalizeApiError treats 4xx as non-retryable except 408 and 429', () => {
  const badRequest = normalizeApiError(serverError('bad request', { status: 400 }, 'invalid_input'));
  assert.equal(badRequest.retryable, false);
  assert.equal(badRequest.status, 400);

  const notFound = normalizeApiError(new LibraryApiError('missing', 404), {
    lead: 'No se encontró la partida.',
  });
  assert.equal(notFound.retryable, false);
  assert.equal(notFound.status, 404);
  assert.match(notFound.message, /Ya no está en la biblioteca/);

  const timeout = normalizeApiError(serverError('timeout', { status: 408 }));
  assert.equal(timeout.retryable, true);

  const rateLimited = normalizeApiError(
    new FaceitServiceError('rate limit', FACEIT_CODES.rateLimited, 429),
  );
  assert.equal(rateLimited.retryable, true);
  assert.equal(rateLimited.code, FACEIT_CODES.rateLimited);
  assert.match(rateLimited.message, /FACEIT/);
});

test('normalizeApiError maps Steam codes and AbortError cleanly', () => {
  const shareErr = normalizeApiError(serverError('bad code', { status: 400 }, STEAM_CODES.invalidShareCode));
  assert.equal(shareErr.retryable, false);
  assert.match(shareErr.message, /CSGO-/);

  const abortErr = normalizeApiError(new DOMException('aborted', 'AbortError'));
  assert.equal(abortErr.code, 'aborted');
  assert.equal(abortErr.retryable, false);
  assert.equal(abortErr.offline, false);
});

test('studioFetchJson parses JSON errors from apiFetch into StudioApiError', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'desktop';
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: 'busy', code: 'generate_work_active' }), {
      status: 409,
      headers: { 'content-type': 'application/json' },
    });

  await assert.rejects(
    studioFetchJson('/api/demos/jobs'),
    (err: unknown) => {
      assert.equal(isStudioApiError(err), true);
      assert.ok(err instanceof StudioApiError);
      assert.equal(err.status, 409);
      assert.equal(err.code, 'generate_work_active');
      assert.equal(err.retryable, false);
      assert.match(err.message, /render o captura en curso/i);
      return true;
    },
  );
});

test('studioFetchJson rejects web-blocked Studio APIs via apiFetch before hitting fetch', async () => {
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response('{}');
  };

  await assert.rejects(
    studioFetchJson('/api/demos/jobs'),
    (err: unknown) => {
      assert.ok(err instanceof StudioApiError);
      assert.equal(err.editionBlocked, true);
      assert.equal(err.retryable, false);
      return true;
    },
  );
  assert.equal(called, false);
});
