import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootErrorScreenHtml } from './boot-error-screen.ts';
import { readLanguage, saveLanguage } from './language.ts';
import { parseStudioSettingsRequest } from './studio-settings-ipc.ts';

test('Studio saves only supported languages and defaults to Spanish', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-language-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'language.txt');
  assert.equal(readLanguage(file), 'es');
  for (const language of ['ru', 'pt', 'en', 'es'] as const) {
    const message = { action: 'set-language', language };
    assert.deepEqual(parseStudioSettingsRequest(message), message);
    assert.equal(saveLanguage(file, language), true);
    assert.equal(readLanguage(file), language);
  }
  writeFileSync(file, 'invalid');
  assert.equal(readLanguage(file), 'es');
  for (const language of ['fr', '', 3, null, '__proto__']) {
    assert.throws(() => parseStudioSettingsRequest({ action: 'set-language', language }));
  }
  assert.throws(() => parseStudioSettingsRequest({ action: 'set-language', language: 'pt', file }));
  const html = bootErrorScreenHtml({
    language: 'ru', message: '<script>', title: '', hint: '', logFile: 'studio.log', logTail: '',
    retryUrl: 'retry', closeOrphansUrl: 'close', offerCloseOrphans: true,
  });
  assert.match(html, /href="close"/);
  assert.match(html, /Повторить/);
  assert.match(html, /&lt;script&gt;/);
});
