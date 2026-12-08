import assert from 'node:assert/strict';
import test from 'node:test';
import { createStudioTrayController, type TrayMenuTemplateItem } from './tray.ts';

function createFakeTray() {
  const state: {
    tooltip: string;
    menu: TrayMenuTemplateItem[];
    clickHandler: (() => void) | null;
    destroyed: boolean;
  } = {
    tooltip: '',
    menu: [],
    clickHandler: null,
    destroyed: false,
  };
  return {
    state,
    handle: {
      setToolTip(tip: string) {
        state.tooltip = tip;
      },
      setContextMenu(items: TrayMenuTemplateItem[]) {
        state.menu = items;
      },
      onClick(listener: () => void) {
        state.clickHandler = listener;
      },
      destroy() {
        state.destroyed = true;
      },
    },
  };
}

test('createStudioTrayController wires Spanish menu items and close-to-tray hide behavior', async () => {
  const fakeTray = createFakeTray();
  let opened = 0;
  let scanned = 0;
  let quitCalled = 0;
  let hidden = 0;
  let fallbackCalled = 0;
  let hideEnabled = true;

  const controller = createStudioTrayController({
    productName: 'SocialPro Studio',
    createTray: () => fakeTray.handle,
    openStudio: () => {
      opened += 1;
    },
    scanAutopilot: async () => {
      scanned += 1;
    },
    confirmQuitWithWork: async () => true,
    orchestrator: () => null,
    shouldHideToTray: () => hideEnabled,
    quitting: () => false,
    quitApp: () => {
      quitCalled += 1;
    },
    reportError: () => {},
  });

  assert.equal(controller.isActive(), true);
  assert.equal(fakeTray.state.tooltip, 'SocialPro Studio');
  assert.deepEqual(
    fakeTray.state.menu.map((item) => item.label),
    ['Abrir Studio', 'Buscar partidas nuevas', 'Salir'],
  );

  fakeTray.state.menu[0]?.click();
  fakeTray.state.clickHandler?.();
  assert.equal(opened, 2);

  fakeTray.state.menu[1]?.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scanned, 1);

  let prevented = false;
  controller.handleWindowClose(
    { preventDefault: () => { prevented = true; } },
    () => { hidden += 1; },
    () => { fallbackCalled += 1; },
  );
  assert.equal(prevented, true);
  assert.equal(hidden, 1);
  assert.equal(fallbackCalled, 0);

  hideEnabled = false;
  prevented = false;
  controller.handleWindowClose(
    { preventDefault: () => { prevented = true; } },
    () => { hidden += 1; },
    () => { fallbackCalled += 1; },
  );
  assert.equal(prevented, false);
  assert.equal(fallbackCalled, 1);

  fakeTray.state.menu[2]?.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(quitCalled, 1);

  controller.dispose();
  assert.equal(fakeTray.state.destroyed, true);
});
