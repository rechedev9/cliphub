import React from 'react';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { RouteCircuitBreaker } from '../dom/circuit-breaker.ts';
import { isRouteAllowedForCs2, parseFaceitRoute, watchSpaNavigation } from '../dom/router.ts';
import { isInsideWidepeek } from '../dom/selectors.ts';
import type { EncountersIndexStatus } from '../faceit/types.ts';
import { FeatureCoordinator } from '../features/registry.tsx';
import { getExtensionVersion } from '../lib/ext-api.ts';
import { sendRuntimeMessage } from '../lib/messaging.ts';
import {
  loadSettings,
  saveSettings,
  subscribeSettings,
  type WidepeekSettings,
} from '../storage/settings.ts';
import { FloatingSettings } from '../ui/floating-settings.tsx';
import { mountShadowWidget } from '../ui/shadow-mount.tsx';

const DEBOUNCE_MS = 220;
const MAX_WAIT_MS = 800;

function isCloudflareChallengePage(): boolean {
  return Boolean(document.querySelector('#challenge-running, #challenge-stage, .cf-turnstile'));
}

export default defineContentScript({
  matches: ['https://*.faceit.com/*'],
  runAt: 'document_idle',
  async main() {
    let settings: WidepeekSettings = await loadSettings();
    let encountersStatus: EncountersIndexStatus | null = null;
    const version = getExtensionVersion();
    const coordinator = new FeatureCoordinator();
    const circuitBreaker = new RouteCircuitBreaker({
      maxTriggers: 15,
      windowMs: 4000,
      cooldownMs: 15000,
    });

    const refreshEncountersStatus = async () => {
      try {
        encountersStatus = await sendRuntimeMessage({ type: 'GET_ENCOUNTERS_STATUS' });
        renderFloatingUi();
      } catch {
        encountersStatus = null;
      }
    };

    const handleSettingsChange = (next: WidepeekSettings) => {
      settings = next;
      void saveSettings(next);
      renderFloatingUi();
      scheduleSync();
    };

    const handleResync = () => {
      void sendRuntimeMessage({ type: 'TRIGGER_ENCOUNTERS_SYNC', force: true })
        .then((status) => {
          encountersStatus = status;
          renderFloatingUi();
        })
        .catch(() => {});
    };

    const floatingMount = mountShadowWidget(
      'widepeek-floating-settings',
      document.body,
      'fixed',
      <FloatingSettings
        settings={settings}
        onChange={handleSettingsChange}
        encountersStatus={encountersStatus}
        onResyncEncounters={handleResync}
        version={version}
      />,
    );

    const renderFloatingUi = () => {
      const route = parseFaceitRoute(window.location.pathname);
      if (!isRouteAllowedForCs2(route) || isCloudflareChallengePage()) {
        floatingMount.host.style.display = 'none';
        floatingMount.update(null);
        return;
      }
      floatingMount.host.style.display = '';
      floatingMount.update(
        <FloatingSettings
          settings={settings}
          onChange={handleSettingsChange}
          encountersStatus={encountersStatus}
          onResyncEncounters={handleResync}
          version={version}
        />,
      );
    };

    const disableFocusMode = () => {
      handleSettingsChange({
        ...settings,
        features: {
          ...settings.features,
          focusMode: false,
        },
      });
    };

    let debounceTimer: number | null = null;
    let firstScheduledAt: number | null = null;

    const clearPendingSync = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      firstScheduledAt = null;
    };

    const runSync = () => {
      const route = parseFaceitRoute(window.location.pathname);
      circuitBreaker.setRoute(route.pathname);
      renderFloatingUi();
      if (!settings.enabled || !isRouteAllowedForCs2(route) || isCloudflareChallengePage()) {
        clearPendingSync();
        coordinator.destroy();
        return;
      }
      if (!circuitBreaker.recordAndAllow()) {
        coordinator.runGlobalAutomation(settings);
        return;
      }
      void coordinator.syncForRoute(route, settings, disableFocusMode);
    };

    const scheduleSync = () => {
      const now = Date.now();
      if (firstScheduledAt === null) {
        firstScheduledAt = now;
      }
      const elapsed = now - firstScheduledAt;
      const remainingMax = Math.max(0, MAX_WAIT_MS - elapsed);
      const delay = Math.min(DEBOUNCE_MS, remainingMax);
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        clearPendingSync();
        runSync();
      }, delay);
    };

    const isExternalMutation = (m: MutationRecord): boolean => {
      if (isInsideWidepeek(m.target)) {
        return false;
      }
      if (m.type === 'childList') {
        const changed = [...m.addedNodes, ...m.removedNodes];
        if (changed.length > 0 && changed.every((node) => isInsideWidepeek(node))) {
          return false;
        }
      }
      return true;
    };

    const observer = new MutationObserver((mutations) => {
      if (mutations.some(isExternalMutation)) {
        scheduleSync();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    const stopNavWatch = watchSpaNavigation(() => {
      coordinator.clearRouteWidgets();
      scheduleSync();
    });

    const unsubscribeSettings = subscribeSettings((next) => {
      settings = next;
      renderFloatingUi();
      scheduleSync();
    });

    void refreshEncountersStatus();
    runSync();

    window.addEventListener('beforeunload', () => {
      clearPendingSync();
      observer.disconnect();
      stopNavWatch();
      unsubscribeSettings();
      coordinator.destroy();
      floatingMount.unmount();
    });
  },
});
