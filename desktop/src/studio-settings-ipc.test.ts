import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isTrustedSettingsSender,
  parseStudioSettingsRequest,
  STUDIO_SETTINGS_ACTION,
} from './studio-settings-ipc.ts';

test('parses only the narrow Studio settings action shape', () => {
  assert.deepEqual(parseStudioSettingsRequest({ action: 'app-info' }), {
    action: STUDIO_SETTINGS_ACTION.appInfo,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'playback-info' }), {
    action: STUDIO_SETTINGS_ACTION.playbackInfo,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'telemetry-status' }), {
    action: STUDIO_SETTINGS_ACTION.telemetryStatus,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'telemetry-update', enabled: false }), {
    action: STUDIO_SETTINGS_ACTION.telemetryUpdate,
    enabled: false,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'telemetry-update', usageEnabled: true }), {
    action: STUDIO_SETTINGS_ACTION.telemetryUpdate,
    usageEnabled: true,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'telemetry-update', enabled: false, usageEnabled: true }), {
    action: STUDIO_SETTINGS_ACTION.telemetryUpdate,
    enabled: false,
    usageEnabled: true,
  });

  assert.deepEqual(parseStudioSettingsRequest({ action: 'assistant-status' }), {
    action: STUDIO_SETTINGS_ACTION.assistantStatus,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'assistant-update', enabled: true }), {
    action: STUDIO_SETTINGS_ACTION.assistantUpdate,
    enabled: true,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'assistant-update', enabled: false, autoApproveStarts: true }), {
    action: STUDIO_SETTINGS_ACTION.assistantUpdate,
    enabled: false,
    autoApproveStarts: true,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'assistant-update', enabled: true, autoApproveDeletes: false }), {
    action: STUDIO_SETTINGS_ACTION.assistantUpdate,
    enabled: true,
    autoApproveDeletes: false,
  });
  assert.deepEqual(parseStudioSettingsRequest({
    action: 'assistant-update',
    enabled: true,
    autoApproveStarts: false,
    autoApproveDeletes: true,
  }), {
    action: STUDIO_SETTINGS_ACTION.assistantUpdate,
    enabled: true,
    autoApproveStarts: false,
    autoApproveDeletes: true,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'teamspeak-plugin-install' }), {
    action: STUDIO_SETTINGS_ACTION.teamspeakPluginInstall,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'startup-status' }), {
    action: STUDIO_SETTINGS_ACTION.startupStatus,
  });
  assert.deepEqual(parseStudioSettingsRequest({ action: 'startup-update', closeToTray: false }), {
    action: STUDIO_SETTINGS_ACTION.startupUpdate,
    closeToTray: false,
  });
  assert.deepEqual(parseStudioSettingsRequest({
    action: 'startup-update',
    closeToTray: true,
    launchAtLogin: true,
    notificationsEnabled: false,
  }), {
    action: STUDIO_SETTINGS_ACTION.startupUpdate,
    closeToTray: true,
    launchAtLogin: true,
    notificationsEnabled: false,
  });

  for (const invalid of [
    null,
    {},
    { action: 'read-key' },
    { action: 'status' },
    { action: 'restart' },
    { action: 'save', apiKey: 'secret' },
    { action: 'app-info', extra: true },
    { action: 'playback-info', includeGPUInfo: true },
    { action: 'teamspeak-plugin-install', path: 'C:\\evil.exe' },
    { action: 'telemetry-update' },
    { action: 'telemetry-update', enabled: 'yes' },
    { action: 'telemetry-update', usageEnabled: 'yes' },
    { action: 'telemetry-update', enabled: true, extra: true },
    { action: 'assistant-status', enabled: true },
    { action: 'assistant-update' },
    { action: 'assistant-update', enabled: 1 },
    { action: 'assistant-update', enabled: true, path: '/tmp/zv-mcp' },
    { action: 'assistant-update', autoApproveStarts: true },
    { action: 'assistant-update', autoApproveDeletes: true },
    { action: 'assistant-update', enabled: true, autoApproveStarts: 'yes' },
    { action: 'assistant-update', enabled: true, autoApproveStarts: undefined },
    { action: 'assistant-update', enabled: true, autoApproveStarts: null },
    { action: 'assistant-update', enabled: true, autoApproveDeletes: 1 },
    { action: 'assistant-update', enabled: true, autoApproveStarts: true, autoApproveDeletes: true, extra: true },
    { action: 'assistant-status', autoApproveStarts: true },
    { action: 'telemetry-update', enabled: true, autoApproveStarts: true },
    { action: 'startup-status', closeToTray: true },
    { action: 'startup-update' },
    { action: 'startup-update', launchAtLogin: 'yes' },
    { action: 'startup-update', closeToTray: true, extra: 1 },
    Object.create({ action: STUDIO_SETTINGS_ACTION.appInfo }),
  ]) {
    assert.throws(() => parseStudioSettingsRequest(invalid), /invalid Studio settings request/);
  }
});

test('trusts only the active top-level web frame and exact origin', () => {
  const trusted = {
    expectedOrigin: 'http://127.0.0.1:3010',
    expectedWebContentsID: 7,
    isMainFrame: true,
    senderURL: 'http://127.0.0.1:3010/settings',
    senderWebContentsID: 7,
  };
  assert.equal(isTrustedSettingsSender(trusted), true);
  assert.equal(isTrustedSettingsSender({ ...trusted, isMainFrame: false }), false);
  assert.equal(isTrustedSettingsSender({ ...trusted, senderWebContentsID: 8 }), false);
  assert.equal(isTrustedSettingsSender({ ...trusted, senderURL: 'http://127.0.0.1:8080/settings' }), false);
  assert.equal(isTrustedSettingsSender({ ...trusted, senderURL: 'https://example.com/settings' }), false);
  assert.equal(isTrustedSettingsSender({ ...trusted, senderURL: 'not a URL' }), false);
  assert.equal(isTrustedSettingsSender({ ...trusted, expectedOrigin: null }), false);
});
