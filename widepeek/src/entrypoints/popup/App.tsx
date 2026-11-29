import React, { useEffect, useState } from 'react';
import type { EncountersIndexStatus } from '../../faceit/types.ts';
import { getExtensionVersion } from '../../lib/ext-api.ts';
import { sendRuntimeMessage } from '../../lib/messaging.ts';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  subscribeSettings,
  type WidepeekSettings,
} from '../../storage/settings.ts';
import { SettingsPanel } from '../../ui/settings-panel.tsx';

export function App(): React.ReactElement {
  const [settings, setSettings] = useState<WidepeekSettings>(DEFAULT_SETTINGS);
  const [encountersStatus, setEncountersStatus] = useState<EncountersIndexStatus | null>(null);

  useEffect(() => {
    void loadSettings().then(setSettings);
    void sendRuntimeMessage({ type: 'GET_ENCOUNTERS_STATUS' })
      .then(setEncountersStatus)
      .catch(() => setEncountersStatus(null));
    return subscribeSettings(setSettings);
  }, []);

  const handleChange = (next: WidepeekSettings) => {
    setSettings(next);
    void saveSettings(next);
  };

  const handleResync = () => {
    void sendRuntimeMessage({ type: 'TRIGGER_ENCOUNTERS_SYNC', force: true })
      .then(setEncountersStatus)
      .catch(() => {});
  };

  return (
    <SettingsPanel
      settings={settings}
      onChange={handleChange}
      encountersStatus={encountersStatus}
      onResyncEncounters={handleResync}
      version={getExtensionVersion()}
      compact
    />
  );
}
