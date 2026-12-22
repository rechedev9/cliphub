import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claudeCodeCommand,
  claudeDesktopConfigSnippet,
  getDesktopSettingsBridge,
  parseAssistantAccess,
  teamSpeakInstallError,
  type DesktopSettingsBridge,
  dataFolderError,
  parseDataFolder,
  readDataFolder,
} from './desktop-settings.ts';

function bridge(): DesktopSettingsBridge {
  return {
    getAppInfo: async () => ({ version: '2.2.9', build: 'production', electronVersion: '37.0.0', chromiumVersion: '138.0.0' }),
    getPlaybackInfo: async () => ({
      available: true,
      state: 'ready',
      electronVersion: '37.0.0',
      chromiumVersion: '138.0.0',
      hardwareAcceleration: 'enabled',
      videoDecode: 'hardware-accelerated',
      scope: 'global',
    }),
    getTelemetry: async () => ({
      available: true,
      enabled: true,
      usageEnabled: true,
      noticeAcknowledged: true,
      supportCode: 'CH-ABCD-1234-5678-90AB-CDEF',
      retentionDays: 30,
      performanceSamplePercent: 10,
    }),
    updateTelemetry: async (update) => ({
      available: true,
      enabled: typeof update === 'boolean' ? update : (update.enabled ?? true),
      usageEnabled: typeof update === 'boolean' ? update : (update.usageEnabled ?? true),
      noticeAcknowledged: true,
      supportCode: 'CH-ABCD-1234-5678-90AB-CDEF',
      retentionDays: 30,
      performanceSamplePercent: 10,
    }),
  };
}

test('returns null outside Electron instead of falling back to HTTP', () => {
  assert.equal(getDesktopSettingsBridge({}), null);
  assert.equal(getDesktopSettingsBridge(null), null);
  assert.equal(getDesktopSettingsBridge({ cliphubSettings: {} }), null);
});

test('rejects an incomplete preload settings surface', () => {
  assert.equal(getDesktopSettingsBridge({ cliphubSettings: { getAppInfo: 'nope' } }), null);
  assert.equal(getDesktopSettingsBridge({ cliphubSettings: { getAppInfo() {}, getTelemetry() {} } }), null);
});

test('returns the complete narrow preload bridge', () => {
  const expected = bridge();
  const got = getDesktopSettingsBridge({ cliphubSettings: expected });

  assert.equal(got, expected);
});

test('keeps the previous settings bridge usable during a desktop update', () => {
  const previousBridge = bridge();
  delete previousBridge.getPlaybackInfo;
  assert.equal(getDesktopSettingsBridge({ cliphubSettings: previousBridge }), previousBridge);
});

test('rejects a malformed optional playback operation', () => {
  assert.equal(getDesktopSettingsBridge({
    cliphubSettings: { ...bridge(), getPlaybackInfo: 'not a function' },
  }), null);
});

test('rejects a malformed optional assistant operation', () => {
  assert.equal(getDesktopSettingsBridge({
    cliphubSettings: { ...bridge(), getAssistantAccess: 'not a function' },
  }), null);
  assert.equal(getDesktopSettingsBridge({
    cliphubSettings: { ...bridge(), updateAssistantAccess: 1 },
  }), null);
});

test('reads an assistant access reply and refuses a failure reply', () => {
  const mcpPath = String.raw`C:\Users\Ana\AppData\Roaming\cliphub-studio\mcp\zv-mcp.exe`;
  assert.deepEqual(parseAssistantAccess({ enabled: true, mcpPath }), { enabled: true, autoApproveStarts: false, autoApproveDeletes: false, mcpCompact: false, mcpPath });
  assert.deepEqual(
    parseAssistantAccess({ enabled: true, autoApproveStarts: true, autoApproveDeletes: true, mcpCompact: true, mcpPath }),
    { enabled: true, autoApproveStarts: true, autoApproveDeletes: true, mcpCompact: true, mcpPath },
  );
  assert.deepEqual(
    parseAssistantAccess({ enabled: false, autoApproveStarts: 'yes', autoApproveDeletes: 1, mcpPath }),
    { enabled: false, autoApproveStarts: false, autoApproveDeletes: false, mcpCompact: false, mcpPath },
  );
  assert.equal(parseAssistantAccess({ ok: false, error: 'No se pudo guardar.' }), null);
  assert.equal(parseAssistantAccess({ enabled: 'yes', mcpPath }), null);
  assert.equal(parseAssistantAccess({ enabled: false, mcpPath: '' }), null);
  assert.equal(parseAssistantAccess(null), null);
});

test('builds the Claude snippets with the path escaped for each format', () => {
  const mcpPath = String.raw`C:\Users\Ana Lopez\AppData\Roaming\cliphub-studio\mcp\zv-mcp.exe`;
  const launch = { mcpPath, mcpCompact: true };
  const desktopSnippet = claudeDesktopConfigSnippet(launch);
  // JSON needs every backslash doubled, and reading it back must give the original path.
  assert.ok(desktopSnippet.includes(String.raw`"command": "C:\\Users\\Ana Lopez\\AppData\\Roaming\\cliphub-studio\\mcp\\zv-mcp.exe"`));
  assert.deepEqual(JSON.parse(desktopSnippet), {
    mcpServers: { 'cliphub-studio': { command: mcpPath, args: ['--compact'] } },
  });
  // A shell command takes the path as typed, quoted because of the space.
  assert.equal(claudeCodeCommand(launch), `claude mcp add cliphub-studio -- "${mcpPath}" --compact`);
  assert.ok(!claudeCodeCommand(launch).includes('\\\\'));
});

test('a stale server or older desktop keeps the original launch command', () => {
  const mcpPath = 'zv-mcp.exe';
  for (const mcpCompact of [false, undefined, 'true']) {
    const launch = parseAssistantAccess({ enabled: true, mcpPath, mcpCompact });
    assert.ok(launch);
    assert.deepEqual(JSON.parse(claudeDesktopConfigSnippet(launch)), {
      mcpServers: { 'cliphub-studio': { command: mcpPath } },
    });
    assert.equal(claudeCodeCommand(launch), 'claude mcp add cliphub-studio -- "zv-mcp.exe"');
  }
});

test('teamSpeakInstallError shows the main process reason or a generic one', () => {
  assert.equal(teamSpeakInstallError({ ok: true }), null);
  assert.equal(teamSpeakInstallError({ ok: false, error: 'Instala TeamSpeak 3.' }), 'Instala TeamSpeak 3.');
  assert.equal(teamSpeakInstallError(undefined), 'No se pudo abrir el plugin de TeamSpeak.');
  assert.equal(teamSpeakInstallError({ ok: false, error: '' }), 'No se pudo abrir el plugin de TeamSpeak.');
});

test('reads the data folder reply and keeps a refusal as the message to show', () => {
  const reply = { ok: true, folder: 'D:\\data', sizeBytes: 2, original: { folder: 'C:\\data', sizeBytes: 1 } };
  assert.deepEqual(parseDataFolder(reply), { folder: 'D:\\data', sizeBytes: 2, original: { folder: 'C:\\data', sizeBytes: 1 } });
  assert.equal(parseDataFolder({ ok: false, error: 'x' }), null);
  assert.equal(dataFolderError({ ok: true }), null);
  assert.equal(dataFolderError({ ok: false, error: 'Hay un render en marcha.' }), 'Hay un render en marcha.');
});

test('a data folder that cannot be read keeps the real reason', () => {
  assert.throws(() => readDataFolder({ ok: false, error: 'EPERM: operation not permitted' }), /EPERM/);
  assert.throws(() => readDataFolder(undefined), /No se pudo leer la carpeta de datos/);
  assert.equal(readDataFolder({ ok: true, folder: 'D:', sizeBytes: 1, original: null }).folder, 'D:');
});
