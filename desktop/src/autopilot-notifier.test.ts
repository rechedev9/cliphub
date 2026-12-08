import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
  AutopilotNotifier,
  type AutopilotNotificationPayload,
} from './autopilot-notifier.ts';

function tempNotifierFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cliphub-notifier-'));
  return path.join(dir, 'autopilot-notifier.json');
}

test('AutopilotNotifier sends at most one grouped notification per day and opens Inicio on click', async () => {
  const notifications: AutopilotNotificationPayload[] = [];
  let openedInicio = 0;
  let currentDate = new Date(2026, 11, 8, 14, 0, 0);
  let matches = [
    { id: 'm1', source: 'faceit', map: 'de_mirage', player_name: 's1mple', status: 'new' },
    { id: 'm2', source: 'steam', map: 'de_inferno', status: 'new' },
  ];

  const notifier = new AutopilotNotifier({
    stateFilePath: tempNotifierFile(),
    orchestrator: () => ({ orchestratorUrl: 'http://127.0.0.1:4100', token: 'tok' }),
    notificationsEnabled: () => true,
    showNotification: (payload) => notifications.push(payload),
    openInicio: () => {
      openedInicio += 1;
    },
    now: () => currentDate,
    fetch: async () => ({
      ok: true,
      json: async () => ({ matches }),
    }),
  });

  const firstSent = await notifier.pollOnce();
  assert.equal(firstSent, true);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]?.title, '2 partidas nuevas detectadas');
  assert.ok(notifications[0]?.body.includes('mirage'));

  notifications[0]?.onClick();
  assert.equal(openedInicio, 1);

  matches = [
    ...matches,
    { id: 'm3', source: 'steam', map: 'de_nuke', status: 'new' },
  ];
  const sameDaySent = await notifier.pollOnce();
  assert.equal(sameDaySent, false);
  assert.equal(notifications.length, 1);

  currentDate = new Date(2026, 11, 9, 9, 0, 0);
  const nextDaySent = await notifier.pollOnce();
  assert.equal(nextDaySent, true);
  assert.equal(notifications.length, 2);
  assert.equal(notifications[1]?.title, '1 partida nueva detectada');
});

test('AutopilotNotifier stays silent when notifications are disabled', async () => {
  const notifications: AutopilotNotificationPayload[] = [];
  const notifier = new AutopilotNotifier({
    stateFilePath: tempNotifierFile(),
    orchestrator: () => ({ orchestratorUrl: 'http://127.0.0.1:4100', token: 'tok' }),
    notificationsEnabled: () => false,
    showNotification: (payload) => notifications.push(payload),
    openInicio: () => {},
    fetch: async () => ({
      ok: true,
      json: async () => ({ matches: [{ id: 'm1', source: 'steam', status: 'new' }] }),
    }),
  });

  assert.equal(await notifier.pollOnce(), false);
  assert.equal(notifications.length, 0);
});
