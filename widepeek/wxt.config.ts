import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  publicDir: 'src/public',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'Widepeek',
    description: 'CS2 FACEIT companion: team Elo & stats, map veto insights, ADR, encounters, demo download, and opt-in automations.',
    permissions: ['storage', 'clipboardWrite'],
    host_permissions: ['https://*.faceit.com/*'],
    icons: {
      16: 'icons/icon-16.png',
      32: 'icons/icon-32.png',
      48: 'icons/icon-48.png',
      128: 'icons/icon-128.png',
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'widepeek@cliphub.gg',
              strict_min_version: '121.0',
              data_collection_permissions: {
                required: ['none'],
              },
            },
          },
        }
      : {}),
  }),
});
