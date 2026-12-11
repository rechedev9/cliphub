import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDeepLinkCoordinator,
  DEEP_LINK_SCHEME,
  extractDeepLinkFromArgv,
  parseDeepLinkPath,
  registerDeepLinkProtocol,
} from './deep-link.ts';
import type { RaisableWindow } from './studio-raise.ts';

const VALID_ROOM = '1-63c8199e-efe6-44b2-b2ba-be93c6570a90';

function fakeWindow(options: { url: string }): RaisableWindow & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isMinimized: () => false,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
    loadURL: async (url: string) => {
      calls.push(`load ${url}`);
    },
    webContents: {
      getURL: () => options.url,
      send: () => calls.push('send'),
    },
  };
}

test('parseDeepLinkPath allows only closed targets and valid FACEIT room IDs', () => {
  assert.equal(parseDeepLinkPath(`socialpro://faceit-match/${VALID_ROOM}`), `/partidas/faceit/${VALID_ROOM}`);
  assert.equal(parseDeepLinkPath('socialpro://inicio'), '/inicio');
  assert.equal(parseDeepLinkPath('socialpro://inicio/'), '/inicio');
  assert.equal(parseDeepLinkPath('socialpro://importar'), '/shorts');
  assert.equal(parseDeepLinkPath('socialpro://importar/'), '/shorts');
  assert.equal(parseDeepLinkPath(`SOCIALPRO://faceit-match/${VALID_ROOM}`), `/partidas/faceit/${VALID_ROOM}`);
});

test('parseDeepLinkPath rejects traversal, query injection, unknown hosts, CRLF, and oversized URLs', () => {
  const rejected = [
    '',
    'http://faceit-match/1-63c8199e-efe6-44b2-b2ba-be93c6570a90',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'socialpro://unknown/path',
    'socialpro://inicio/extra',
    'socialpro://importar/extra',
    'socialpro://faceit-match',
    'socialpro://faceit-match/',
    'socialpro://faceit-match/..',
    'socialpro://faceit-match/../settings',
    `socialpro://faceit-match/${VALID_ROOM}/extra`,
    `socialpro://faceit-match/${VALID_ROOM}?next=//evil.example`,
    `socialpro://faceit-match/${VALID_ROOM}#frag`,
    `socialpro://user:pass@faceit-match/${VALID_ROOM}`,
    `socialpro://faceit-match:8080/${VALID_ROOM}`,
    'socialpro://faceit-match/not-a-valid-id!',
    'socialpro://faceit-match/%2e%2e',
    `socialpro://faceit-match/${VALID_ROOM}\r\n`,
    `socialpro://faceit-match/${VALID_ROOM}\\bad`,
    `socialpro://faceit-match/${VALID_ROOM} `,
    `socialpro://faceit-match/1-${'a'.repeat(600)}`,
  ];

  for (const input of rejected) {
    assert.equal(parseDeepLinkPath(input), null, input);
  }
});

test('extractDeepLinkFromArgv selects the first valid deep link from argv', () => {
  assert.equal(
    extractDeepLinkFromArgv(['C:\\Studio\\SocialPro.exe', '--allow-file-access-from-files', `socialpro://faceit-match/${VALID_ROOM}`]),
    `/partidas/faceit/${VALID_ROOM}`,
  );
  assert.equal(
    extractDeepLinkFromArgv(['C:\\Studio\\SocialPro.exe', 'socialpro://evil', 'socialpro://inicio']),
    '/inicio',
  );
  assert.equal(extractDeepLinkFromArgv(['C:\\Studio\\SocialPro.exe', '--updated']), null);
});

test('registerDeepLinkProtocol registers socialpro scheme for packaged and dev apps', () => {
  const calls: Array<{ protocol: string; path?: string; args?: string[] }> = [];
  const ok = registerDeepLinkProtocol({
    setAsDefaultProtocolClient: (protocol, execPath, args) => {
      calls.push({ protocol, path: execPath, args });
      return true;
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(calls, [{ protocol: DEEP_LINK_SCHEME, path: undefined, args: undefined }]);

  const devCalls: Array<{ protocol: string; path?: string; args?: string[] }> = [];
  const devOk = registerDeepLinkProtocol(
    {
      setAsDefaultProtocolClient: (protocol, execPath, args) => {
        devCalls.push({ protocol, path: execPath, args });
        return true;
      },
    },
    { defaultApp: true, execPath: 'electron.exe', argv: ['electron.exe', 'dist/entry.js'] },
  );
  assert.equal(devOk, true);
  assert.equal(devCalls[0]?.protocol, DEEP_LINK_SCHEME);
  assert.equal(devCalls[0]?.path, 'electron.exe');
  assert.equal(devCalls[0]?.args?.length, 1);
});

test('registerDeepLinkProtocol leaves a Microsoft Store package to its manifest', () => {
  let registered = false;
  const ok = registerDeepLinkProtocol(
    { setAsDefaultProtocolClient: () => { registered = true; return true; } },
    { windowsStore: true },
  );
  assert.equal(ok, true);
  assert.equal(registered, false);
});

test('deep link coordinator handles initial launch, booting second-instance, and live second-instance', async () => {
  const origin = 'http://127.0.0.1:4200';
  const win = fakeWindow({ url: `${origin}/inicio` });
  let ready = false;
  const routed: string[] = [];

  const coordinator = createDeepLinkCoordinator({
    initialArgv: ['studio.exe', `socialpro://faceit-match/${VALID_ROOM}`],
    window: () => win,
    webOrigin: () => (ready ? origin : null),
    isReady: () => ready,
    log: () => {},
  });

  assert.equal(coordinator.consumeInitialPath(), `/partidas/faceit/${VALID_ROOM}`);
  assert.equal(coordinator.consumeInitialPath(), '/inicio');

  await coordinator.handleSecondInstance(['studio.exe', 'socialpro://importar']);
  assert.equal(coordinator.consumeInitialPath(), '/shorts');

  ready = true;
  coordinator.wireReady(
    async (req) => {
      routed.push(req.path);
      return true;
    },
    { setAsDefaultProtocolClient: () => true },
  );

  await coordinator.handleSecondInstance(['studio.exe', `socialpro://faceit-match/${VALID_ROOM}`]);
  assert.deepEqual(routed, [`/partidas/faceit/${VALID_ROOM}`]);
  assert.ok(win.calls.includes('show'));
  assert.ok(win.calls.includes('focus'));
  assert.ok(!win.calls.some((call) => call.startsWith('load')));

  coordinator.wireReady(async () => false, { setAsDefaultProtocolClient: () => true });
  await coordinator.handleSecondInstance(['studio.exe', 'socialpro://inicio']);
  assert.ok(win.calls.includes(`load ${origin}/inicio`));
});
