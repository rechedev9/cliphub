import test from 'node:test';
import assert from 'node:assert/strict';
import { capturesAdvice, diskShortfallText, storageDiskWarning } from './storage-disk-warning.ts';

const GIB = 1024 ** 3;

test('there is no disk warning while the preflight is unknown or the disk is not low', () => {
  assert.equal(storageDiskWarning(undefined, 0), null);
  assert.equal(storageDiskWarning({ known: false, required_bytes: 2 * GIB, low: false }, 0), null);
  assert.equal(storageDiskWarning({ known: true, required_bytes: 2 * GIB, low: false, free_bytes: 5 * GIB }, 0), null);
  assert.equal(storageDiskWarning({ known: true, required_bytes: 2 * GIB, low: true }, 0), null);
});

test('a low disk reports what is free, what is required and what does not fit', () => {
  const warning = storageDiskWarning(
    { known: true, free_bytes: 1 * GIB, required_bytes: 3 * GIB, low: true },
    4 * GIB,
  );
  assert.ok(warning !== null);
  assert.equal(warning.freeBytes, 1 * GIB);
  assert.equal(warning.requiredBytes, 3 * GIB);
  assert.equal(warning.shortfallBytes, 2 * GIB);
  assert.equal(warning.recoverableBytes, 4 * GIB);
  assert.equal(diskShortfallText(warning), 'Para grabar y renderizar hacen falta 3 GB: faltan 2 GB.');
});

test('captures advice tells how much can be freed and drops the button when nothing can be freed', () => {
  assert.deepEqual(capturesAdvice(4 * GIB), { text: 'Puedes liberar 4 GB de capturas.', action: true });
  assert.deepEqual(capturesAdvice(0), { text: 'No hay capturas que puedas liberar.', action: false });
  assert.deepEqual(capturesAdvice(null), { text: 'Comprobando cuánto se puede liberar de capturas…', action: false });
});
