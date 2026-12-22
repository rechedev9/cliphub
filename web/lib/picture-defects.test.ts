import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describePictureWarning, pictureDefectLines } from './picture-defects.ts';

const FROZEN = 'segment seg-001 picture frozen for 0.817s from 8.467s (49 repeated frames); the capture stopped delivering new frames';
const BLACK = 'segment seg-002 picture black for 3.000s from 2.000s (180 dark frames); the capture did not draw the game';

test('picture warnings name the segment, the length and the second in Spanish', () => {
  assert.equal(describePictureWarning(FROZEN), 'La captura de seg-001 se queda congelada durante 0.8 s, desde su segundo 8.5.');
  assert.equal(describePictureWarning(BLACK), 'La captura de seg-002 sale en negro durante 3.0 s, desde su segundo 2.0.');
});

test('other warnings stay as they are and out of the player list', () => {
  const other = 'quality seg-001: unexpected_output_resolution';
  assert.equal(describePictureWarning(other), other);
  assert.deepEqual(pictureDefectLines([other, BLACK]), [describePictureWarning(BLACK)]);
});
