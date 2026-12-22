import assert from 'node:assert/strict';
import { test } from 'node:test';

import { audioDefectLines, describeWarning, warningsOfVideo } from './audio-defects.ts';

test('an audio defect warning names the take, the second and the first stage in Spanish', () => {
  assert.equal(
    describeWarning('audio defect: gap at 4.210s in take take0002 of segment seg-003, first seen in HLAE audio'),
    'Corte de audio en 0:04,21 de la toma take0002 (seg-003). Ya estaba en el audio que grabó HLAE.',
  );
  assert.equal(
    describeWarning('audio defect: click at 1.000s in take take0000 of segment seg-001, first seen in muxed segment'),
    'Clic de audio en 0:01,00 de la toma take0000 (seg-001). Aparece al unir el audio y el vídeo del segmento.',
  );
  assert.equal(
    describeWarning('audio defect: click at 12.300s in video seg-003, first seen in final video'),
    'Clic de audio en 0:12,30 del vídeo seg-003. Aparece primero en el vídeo final.',
  );
  assert.equal(
    describeWarning('audio defect: gap at 2.000s in video seg-003, seen in final video; its capture already has audio defects'),
    'Corte de audio en 0:02,00 del vídeo seg-003. La captura de este vídeo ya tenía fallos de audio.',
  );
});

test('other render warnings pass through unchanged and stay out of the audio list', () => {
  assert.equal(describeWarning('frozen frame at 00:12.400'), 'frozen frame at 00:12.400');
  assert.deepEqual(
    audioDefectLines(['frozen frame at 00:12.400', 'audio defect: click at 1.000s in video seg-001, first seen in final video']),
    ['Clic de audio en 0:01,00 del vídeo seg-001. Aparece primero en el vídeo final.'],
  );
});

test('a capture defect that names its videos reads the same in Spanish', () => {
  assert.equal(
    describeWarning('audio defect: gap at 4.210s in take take0002 of segment seg-003, first seen in HLAE audio; in video hook-none, hook-text'),
    'Corte de audio en 0:04,21 de la toma take0002 (seg-003). Ya estaba en el audio que grabó HLAE.',
  );
});

test('each video of a render only shows its own audio defects', () => {
  const shared = 'frozen frame at 00:12.400';
  const captureOfFirst = 'audio defect: gap at 1.000s in take take0000 of segment seg-001, first seen in HLAE audio; in video seg-001';
  const captureOfBoth = 'audio defect: click at 3.000s in take take0002 of segment seg-003, first seen in muxed segment; in video seg-001, seg-002';
  const finalOfSecond = 'audio defect: gap at 2.000s in video seg-002, first seen in final video';
  const warnings = [shared, captureOfFirst, captureOfBoth, finalOfSecond];
  assert.deepEqual(warningsOfVideo(warnings, 'seg-001'), [shared, captureOfFirst, captureOfBoth]);
  assert.deepEqual(warningsOfVideo(warnings, 'seg-002'), [shared, captureOfBoth, finalOfSecond]);
});

test('a late defect reads like the clock of the player', () => {
  assert.match(describeWarning('audio defect: gap at 1832.500s in video seg-001, first seen in final video'), /en 30:32,50 del/);
  assert.match(describeWarning('audio defect: gap at 59.999s in video seg-001, first seen in final video'), /en 1:00,00 del/);
});

test('a video whose origin or whole check is missing never reads as clean', () => {
  const unknown = 'audio defect: gap at 1.000s in video seg-001, seen in final video; its capture was not checked';
  const unchecked = 'audio defect: could not check video seg-002';
  const more = 'audio defect: 7 more in video seg-001';
  const music = 'audio defect: could not check the music of video seg-002';
  const all = [unknown, unchecked, more, music];
  assert.deepEqual(warningsOfVideo(all, 'seg-001'), [unknown, more]);
  assert.deepEqual(warningsOfVideo(all, 'seg-002'), [unchecked, music]);
  assert.equal(audioDefectLines(all).length, 4);
  assert.match(describeWarning(unknown), /No se sabe si ya estaba en la captura/);
  assert.match(
    describeWarning('audio defect: gap at 1.000s in take take0000 of segment seg-001, first seen in muxed segment, HLAE audio not checked; in video seg-001'),
    /No se pudo comprobar el audio de HLAE\.$/,
  );
});
