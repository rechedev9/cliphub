import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server.js';
import { config, proxy } from '../../proxy.ts';

function apiRequest(headers: Record<string, string>): NextRequest {
  return new NextRequest('http://127.0.0.1:3000/api/jobs', { headers });
}

test('proxy permits same-origin reads through the real Next boundary', async () => {
  const response = await proxy(apiRequest({
    host: '127.0.0.1:3000',
    origin: 'http://127.0.0.1:3000',
    'sec-fetch-site': 'same-origin',
  }));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-middleware-next'), '1');
});

test('proxy rejects cross-origin and DNS-rebound reads', async () => {
  const cases = [
    {
      headers: {
        host: '127.0.0.1:3000',
        origin: 'https://attacker.example',
        'sec-fetch-site': 'cross-site',
      },
      error: 'cross-site request blocked',
    },
    {
      headers: {
        host: 'attacker.example:3000',
        origin: 'http://attacker.example:3000',
        'sec-fetch-site': 'same-origin',
      },
      error: 'local API host rejected',
    },
  ];

  for (const { headers, error } of cases) {
    const response = await proxy(apiRequest(headers));
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error });
  }
});

test('proxy preserves the API matcher and streaming-route exclusions', () => {
  assert.deepEqual(config, {
    matcher: [
      '/api/((?!demos/scan/?$|library/demos/?$|library/uploads/?$|library/import-package/?$|library/matches/[^/]+/voice/?$|library/matches/[^/]+/replay-video/?$|streams/?$|editor/assets/?$|full-demo/overlay-images/?$|demos/[^/]+/player-card/image/?$|session/bootstrap/?$|voice-plugin/gamestate/?$).*)',
      '/((?!api|_next/|favicon|icon\\.svg|.*\\..*).*)',
      '/(algoritmos|players|resultados|stratbook|tactical)/:path*',
    ],
  });
});

test('proxy: excluded API routes keep their own in-handler guard', async () => {
  for (const path of ['/api/streams', '/api/editor/assets', '/api/library/demos', '/api/library/uploads', '/api/session/bootstrap', '/api/demos/0d2c7f3e-5b1a-4c8e-9f00-1a2b3c4d5e6f/player-card/image']) {
    const response = await proxy(new NextRequest(`http://127.0.0.1:3000${path}`, {
      headers: { host: 'attacker.example:3000' },
    }));
    assert.equal(response.headers.get('x-middleware-next'), '1', path);
  }
});

async function inWebEdition<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env.NEXT_PUBLIC_CLIPHUB_EDITION;
  process.env.NEXT_PUBLIC_CLIPHUB_EDITION = 'web';
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_CLIPHUB_EDITION;
    else process.env.NEXT_PUBLIC_CLIPHUB_EDITION = previous;
  }
}

/** An access token the proxy can read the expiry of; the server checks the signature. */
function accessToken(expiresInMs: number): string {
  const payload = Buffer.from(JSON.stringify({ uid: 'u', sid: 's', ws: 'w', exp: Date.now() + expiresInMs })).toString('base64url');
  return `${payload}.signature`;
}

function signedIn(path: string, init: { method?: string; headers?: Record<string, string> } = {}): NextRequest {
  return new NextRequest(`https://clipmind.test${path}`, {
    method: init.method,
    headers: { host: 'clipmind.test', cookie: `cm_access=${accessToken(10 * 60_000)}; cm_refresh=r`, ...init.headers },
  });
}

test('proxy: the web edition redirects desktop pages to the download page', async () => {
  await inWebEdition(async () => {
    for (const path of ['/shorts', '/shorts/abc', '/mis-videos', '/jugadores/faceit', '/resultados/old?x=1']) {
      const response = await proxy(signedIn(path));
      assert.equal(response.status, 307, path);
      const location = response.headers.get('location') ?? '';
      assert.equal(new URL(location).pathname, '/descargar', path);
      assert.equal(new URL(location).search, '', path);
    }
  });
});

test('proxy: the web edition answers 404 for desktop API prefixes', async () => {
  await inWebEdition(async () => {
    for (const path of ['/api/demos/scan', '/api/faceit/matches/1-abc/import']) {
      const response = await proxy(signedIn(path, { method: 'POST' }));
      assert.equal(response.status, 404, path);
      assert.deepEqual(await response.json(), { error: 'not available in this edition' });
    }
  });
});

test('proxy: the web edition sends a visitor without a sign-in to the login page', async () => {
  await inWebEdition(async () => {
    const page = await proxy(new NextRequest('https://clipmind.test/partidas?map=de_dust2', { headers: { host: 'clipmind.test' } }));
    assert.equal(page.status, 307);
    const location = new URL(page.headers.get('location') ?? '');
    assert.equal(location.pathname, '/iniciar-sesion');
    assert.equal(location.searchParams.get('next'), '/partidas?map=de_dust2');

    const api = await proxy(new NextRequest('https://clipmind.test/api/library/matches', { headers: { host: 'clipmind.test' } }));
    assert.equal(api.status, 401);
    assert.deepEqual(await api.json(), { error: 'sign in required', code: 'unauthorized' });
  });
});

test('proxy: the web edition lets the account forms through and clears a dead sign-in', async () => {
  await inWebEdition(async () => {
    for (const path of ['/iniciar-sesion', '/crear-cuenta', '/confirmar', '/recuperar', '/restablecer', '/descargar', '/api/cm/auth/login']) {
      const response = await proxy(new NextRequest(`https://clipmind.test${path}`, { headers: { host: 'clipmind.test' } }));
      assert.equal(response.headers.get('x-middleware-next'), '1', path);
    }
    // Expired access token and no refresh token: the cookie is dropped with the redirect.
    const expired = await proxy(new NextRequest('https://clipmind.test/partidas', {
      headers: { host: 'clipmind.test', cookie: `cm_access=${accessToken(-60_000)}` },
    }));
    assert.equal(expired.status, 307);
    assert.match(expired.headers.get('set-cookie') ?? '', /cm_access=;/);
  });
});

test('proxy: the web edition hands a live token to the handlers and discards one from the browser', async () => {
  await inWebEdition(async () => {
    const response = await proxy(signedIn('/api/library/matches', { headers: { 'x-cm-access': 'forged' } }));
    assert.equal(response.headers.get('x-middleware-next'), '1');
    const forwarded = response.headers.get('x-middleware-request-x-cm-access') ?? '';
    assert.notEqual(forwarded, 'forged');
    assert.match(forwarded, /^[A-Za-z0-9_-]+\.signature$/);

    const publicPage = await proxy(new NextRequest('https://clipmind.test/iniciar-sesion', { headers: { host: 'clipmind.test', 'x-cm-access': 'forged' } }));
    assert.equal(publicPage.headers.get('x-middleware-request-x-cm-access') ?? '', '');
  });
});

test('proxy: the web edition refuses a cross-site mutation', async () => {
  await inWebEdition(async () => {
    const response = await proxy(signedIn('/api/library/teams', {
      method: 'POST',
      headers: { origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site' },
    }));
    assert.equal(response.status, 403);
    const sameOrigin = await proxy(signedIn('/api/library/teams', {
      method: 'POST',
      headers: { origin: 'https://clipmind.test', 'sec-fetch-site': 'same-origin' },
    }));
    assert.equal(sameOrigin.headers.get('x-middleware-next'), '1');
  });
});

test('proxy: the desktop edition has no account pages or account API', async () => {
  for (const path of ['/api/cm/auth/login', '/api/cm/workspaces']) {
    const response = await proxy(new NextRequest(`http://127.0.0.1:3000${path}`));
    assert.equal(response.status, 404, path);
  }
  const page = await proxy(new NextRequest('http://127.0.0.1:3000/iniciar-sesion'));
  assert.equal(page.status, 307);
  assert.equal(new URL(page.headers.get('location') ?? '').pathname, '/');
});

test('proxy: the web edition opens a page reached from an email link, and still refuses a cross-site read', async () => {
  await inWebEdition(async () => {
    const link = { host: 'clipmind.test', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
    for (const path of ['/confirmar?token=t', '/restablecer?token=t']) {
      const response = await proxy(new NextRequest(`https://clipmind.test${path}`, { headers: link }));
      assert.equal(response.headers.get('x-middleware-next'), '1', path);
    }
    // An invitation needs a sign-in first, and the link survives it.
    const invite = await proxy(new NextRequest('https://clipmind.test/invitacion?token=t', { headers: link }));
    assert.equal(new URL(invite.headers.get('location') ?? '').searchParams.get('next'), '/invitacion?token=t');
    const read = await proxy(signedIn('/api/library/matches', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' } }));
    assert.equal(read.status, 403);
  });
});

async function withDemoHome<T>(home: string | undefined, run: () => Promise<T>): Promise<T> {
  const previous = process.env.CLIPHUB_DEMO_HOME;
  if (home === undefined) delete process.env.CLIPHUB_DEMO_HOME;
  else process.env.CLIPHUB_DEMO_HOME = home;
  try {
    return await inWebEdition(run);
  } finally {
    if (previous === undefined) delete process.env.CLIPHUB_DEMO_HOME;
    else process.env.CLIPHUB_DEMO_HOME = previous;
  }
}

function demoVisitor(path: string, init: { method?: string; headers?: Record<string, string> } = {}): NextRequest {
  return new NextRequest(`https://clipmind.test${path}`, {
    method: init.method,
    headers: { host: 'clipmind.test', cookie: 'cm_demo=1', ...init.headers },
  });
}

test('proxy: /demo opens the demo team and marks the visitor', async () => {
  await withDemoHome('/equipos/iberian', async () => {
    const response = await proxy(new NextRequest('https://clipmind.test/demo', { headers: { host: 'clipmind.test' } }));
    assert.equal(response.status, 307);
    assert.equal(new URL(response.headers.get('location') ?? '').pathname, '/equipos/iberian');
    assert.match(response.headers.get('set-cookie') ?? '', /cm_demo=1/);
  });
  await withDemoHome(undefined, async () => {
    const response = await proxy(new NextRequest('https://clipmind.test/demo', { headers: { host: 'clipmind.test' } }));
    assert.equal(new URL(response.headers.get('location') ?? '').pathname, '/crear-cuenta');
    assert.doesNotMatch(response.headers.get('set-cookie') ?? '', /cm_demo/);
  });
});

test('proxy: a demo visitor reads, cannot write and is sent to sign up for account pages', async () => {
  await withDemoHome('/equipos/iberian', async () => {
    const read = await proxy(demoVisitor('/api/library/teams', { headers: { 'x-cm-access': 'forged' } }));
    assert.equal(read.headers.get('x-middleware-next'), '1');
    assert.equal(read.headers.get('x-middleware-request-x-cm-access') ?? '', '');

    const page = await proxy(demoVisitor('/partidas'));
    assert.equal(page.headers.get('x-middleware-next'), '1');

    const write = await proxy(demoVisitor('/api/library/teams', { method: 'POST', headers: { origin: 'https://clipmind.test' } }));
    assert.equal(write.status, 403);
    assert.deepEqual(await write.json(), { error: 'the demo is read-only', code: 'demo_read_only' });

    const account = await proxy(demoVisitor('/cuenta'));
    assert.equal(new URL(account.headers.get('location') ?? '').pathname, '/crear-cuenta');
    const accountApi = await proxy(demoVisitor('/api/cm/workspaces'));
    assert.equal(accountApi.status, 401);
  });
  // With the demo off, the cookie opens nothing.
  await withDemoHome(undefined, async () => {
    const api = await proxy(demoVisitor('/api/library/teams'));
    assert.equal(api.status, 401);
  });
});

test('proxy: someone signed in who opens /demo goes to their own library and loses the demo', async () => {
  await withDemoHome('/equipos/iberian', async () => {
    const cookie = `cm_access=${accessToken(10 * 60_000)}; cm_refresh=r; cm_demo=1`;
    const demo = await proxy(signedIn('/demo', { headers: { cookie } }));
    assert.equal(new URL(demo.headers.get('location') ?? '').pathname, '/');
    assert.match(demo.headers.get('set-cookie') ?? '', /cm_demo=;/);
    const read = await proxy(signedIn('/api/library/teams', { headers: { cookie } }));
    assert.match(read.headers.get('set-cookie') ?? '', /cm_demo=;/);
  });
});

test('proxy: a demo visitor with a dead sign-in has it dropped once', async () => {
  await withDemoHome('/equipos/iberian', async () => {
    const response = await proxy(demoVisitor('/partidas', { headers: { cookie: `cm_access=${accessToken(-60_000)}; cm_demo=1` } }));
    assert.equal(response.headers.get('x-middleware-next'), '1');
    assert.match(response.headers.get('set-cookie') ?? '', /cm_access=;/);
  });
});
