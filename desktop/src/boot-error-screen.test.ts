import test from 'node:test';
import assert from 'node:assert/strict';
import { bootErrorScreenHtml } from './boot-error-screen.ts';

const base = {
  title: 'ClipHub Studio no pudo arrancar',
  message: 'orchestrator terminó inesperadamente (código 1)',
  hint: 'Vuelve a abrir la app.',
  logFile: String.raw`C:\Users\player\AppData\Roaming\cliphub-studio\studio.log`,
  logTail: 'fatal: data directory lease',
  retryUrl: 'https://retry.cliphub.invalid/',
  closeOrphansUrl: 'https://close-orphans.cliphub.invalid/',
};

test('offers to close the old ClipHub process only when one holds the data', () => {
  const plain = bootErrorScreenHtml({ ...base, offerCloseOrphans: false });
  assert.match(plain, /href="https:\/\/retry\.cliphub\.invalid\/"[^>]*>Reintentar</);
  assert.doesNotMatch(plain, /Cerrar el proceso anterior/);

  const withOrphan = bootErrorScreenHtml({ ...base, offerCloseOrphans: true });
  assert.match(withOrphan, /href="https:\/\/close-orphans\.cliphub\.invalid\/"[^>]*>Cerrar el proceso anterior y reintentar</);
});

test('escapes the error and the log path', () => {
  const html = bootErrorScreenHtml({ ...base, message: '<script>x</script>', offerCloseOrphans: false });
  assert.doesNotMatch(html, /<script>x/);
  assert.match(html, /&lt;script&gt;x/);
});
