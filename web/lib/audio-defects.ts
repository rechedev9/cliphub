import { formatDecimal } from './format.ts';

const CAPTURE = /^audio defect: (gap|click) at (\d+\.\d+)s in take (\S+) of segment (\S+), first seen in (HLAE audio|muxed segment(?:, HLAE audio not checked)?)(?:; in video (.+))?$/;
const FINAL = /^audio defect: (gap|click) at (\d+\.\d+)s in video (\S+), (.+)$/;
const MORE = /^audio defect: (\d+) more in video (\S+)$/;
const UNCHECKED = /^audio defect: could not check video (\S+)$/;
const MUSIC_UNCHECKED = /^audio defect: could not check the music of video (\S+)$/;

function defectName(kind: string): string {
  return kind === 'gap' ? 'Corte de audio' : 'Clic de audio';
}

function playerTime(seconds: string): string {
  const hundredths = Math.round(Number(seconds) * 100);
  const rest = formatDecimal((hundredths % 6000) / 100, 2).padStart(5, '0');
  return `${Math.floor(hundredths / 6000)}:${rest}`;
}

function captureOrigin(stage: string): string {
  if (stage === 'HLAE audio') return 'Ya estaba en el audio que grabó HLAE.';
  if (stage === 'muxed segment') return 'Aparece al unir el audio y el vídeo del segmento.';
  return 'Está en el segmento grabado. No se pudo comprobar el audio de HLAE.';
}

function finalOrigin(stage: string): string {
  if (stage === 'first seen in final video') return 'Aparece primero en el vídeo final.';
  if (stage.endsWith('its capture was not checked')) return 'No se sabe si ya estaba en la captura, porque su audio no se comprobó.';
  return 'La captura de este vídeo ya tenía fallos de audio.';
}

function describeAudio(warning: string): string | null {
  const capture = CAPTURE.exec(warning);
  if (capture !== null) {
    const [, kind, seconds, take, segment, stage] = capture;
    return `${defectName(kind)} en ${playerTime(seconds)} de la toma ${take} (${segment}). ${captureOrigin(stage)}`;
  }
  const final = FINAL.exec(warning);
  if (final !== null) {
    const [, kind, seconds, video, stage] = final;
    return `${defectName(kind)} en ${playerTime(seconds)} del vídeo ${video}. ${finalOrigin(stage)}`;
  }
  const more = MORE.exec(warning);
  if (more !== null) return `Hay más fallos de audio en el vídeo ${more[2]}, sin mostrar: ${more[1]}.`;
  const unchecked = UNCHECKED.exec(warning);
  if (unchecked !== null) return `No se pudo comprobar el audio del vídeo ${unchecked[1]}.`;
  const music = MUSIC_UNCHECKED.exec(warning);
  if (music !== null) return `No se pudo comprobar la música del vídeo ${music[1]}: algún fallo puede ser de la propia música.`;
  return null;
}

export function describeWarning(warning: string): string {
  return describeAudio(warning) ?? warning;
}

export function audioDefectLines(warnings: readonly string[]): string[] {
  return warnings.flatMap((warning) => describeAudio(warning) ?? []);
}

export function warningsOfVideo(warnings: readonly string[], video: string): string[] {
  return warnings.filter((warning) => {
    const videos = CAPTURE.exec(warning)?.[6]?.split(', ')
      ?? FINAL.exec(warning)?.slice(3, 4)
      ?? MORE.exec(warning)?.slice(2, 3)
      ?? UNCHECKED.exec(warning)?.slice(1, 2)
      ?? MUSIC_UNCHECKED.exec(warning)?.slice(1, 2);
    return videos === undefined || videos.includes(video);
  });
}
