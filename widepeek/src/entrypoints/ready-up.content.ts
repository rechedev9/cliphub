import { defineContentScript } from 'wxt/utils/define-content-script';
import { DialogEpisodeTracker } from '../dom/accept-labels.ts';
import { findReadyCheckButton } from '../dom/ready-check.ts';
import { isRouteAllowedForCs2, parseFaceitRoute } from '../dom/router.ts';
import { openReadyUpPrompt, type ReadyUpPrompt } from '../features/automation/ready-up-prompt.ts';
import { loadSettings, subscribeSettings, type WidepeekSettings } from '../storage/settings.ts';

const SCAN_INTERVAL_MS = 500;
const CANCEL_HOLD_MS = 30_000;
const ACCEPTED_NOTICE_MS = 3200;

function isVisibleRouteAllowed(): boolean {
  let pathname: string;
  try {
    pathname = window.top?.location.pathname ?? window.location.pathname;
  } catch {
    return true;
  }
  return isRouteAllowedForCs2(parseFaceitRoute(pathname));
}

interface PendingAccept {
  key: string;
  timer: number;
  prompt: ReadyUpPrompt;
}

export default defineContentScript({
  matches: ['https://*.faceit.com/*'],
  allFrames: true,
  matchAboutBlank: true,
  runAt: 'document_idle',
  async main() {
    let settings: WidepeekSettings = await loadSettings();
    const tracker = new DialogEpisodeTracker('ready');
    const completedKeys = new Set<string>();
    const cancelledKeys = new Set<string>();
    let pending: PendingAccept | null = null;
    let acceptedNotice: { prompt: ReadyUpPrompt; timer: number } | null = null;

    const closeAcceptedNotice = () => {
      if (acceptedNotice) {
        window.clearTimeout(acceptedNotice.timer);
        acceptedNotice.prompt.close();
        acceptedNotice = null;
      }
    };

    const clearPending = () => {
      if (pending) {
        window.clearTimeout(pending.timer);
        pending.prompt.close();
        pending = null;
      }
    };

    const isActive = () =>
      settings.enabled &&
      settings.features.autoReadyUp &&
      isVisibleRouteAllowed();

    const scan = () => {
      if (!isActive()) {
        tracker.end();
        clearPending();
        return;
      }
      const key = tracker.observe(findReadyCheckButton(document) !== null, Date.now());
      if (key === null || completedKeys.has(key) || cancelledKeys.has(key) || pending?.key === key) {
        return;
      }
      clearPending();
      closeAcceptedNotice();
      const delaySec = settings.autoReadyDelaySec;
      const prompt = openReadyUpPrompt(`Auto Ready-Up (${delaySec}s)`, 'Accepting match found dialog...', () => {
        cancelledKeys.add(key);
        tracker.hold(Date.now() + CANCEL_HOLD_MS);
        clearPending();
      });
      if (!prompt) {
        return;
      }
      const timer = window.setTimeout(() => {
        pending = null;
        const live = findReadyCheckButton(document);
        if (!isActive() || !live) {
          prompt.close();
          return;
        }
        live.click();
        completedKeys.add(key);
        prompt.setText('Auto Ready-Up', 'Match accepted');
        prompt.hideCancel();
        acceptedNotice = { prompt, timer: window.setTimeout(closeAcceptedNotice, ACCEPTED_NOTICE_MS) };
      }, delaySec * 1000);
      pending = { key, timer, prompt };
    };

    let queued = false;
    const queueScan = () => {
      if (queued) {
        return;
      }
      queued = true;
      window.setTimeout(() => {
        queued = false;
        scan();
      }, 0);
    };

    const observer = new MutationObserver(queueScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    const interval = window.setInterval(queueScan, SCAN_INTERVAL_MS);
    const unsubscribe = subscribeSettings((next) => {
      settings = next;
      queueScan();
    });
    queueScan();

    window.addEventListener('pagehide', (event) => {
      clearPending();
      closeAcceptedNotice();
      if (event.persisted) {
        tracker.end();
        return;
      }
      observer.disconnect();
      window.clearInterval(interval);
      unsubscribe();
    });
  },
});
