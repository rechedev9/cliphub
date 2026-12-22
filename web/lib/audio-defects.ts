const CAPTURE = /^audio defect: (gap|click) at (\d+\.\d+)s in take (\S+) of segment (\S+), first seen in (HLAE audio|muxed segment)(?:; in video (.+))?$/;
const FINAL = /^audio defect: (gap|click) at (\d+\.\d+)s in video (\S+), (.+)$/;

function defectName(kind: string): string {
  return kind === 'gap' ? 'Corte de audio' : 'Clic de audio';
}

export function describeWarning(warning: string): string {
  const capture = CAPTURE.exec(warning);
  if (capture !== null) {
    const [, kind, seconds, take, segment, stage] = capture;
    const origin = stage === 'HLAE audio'
      ? 'Ya estaba en el audio que grabó HLAE.'
      : 'Aparece al unir el audio y el vídeo del segmento.';
    return `${defectName(kind)} en el segundo ${seconds} de la toma ${take} (${segment}). ${origin}`;
  }
  const final = FINAL.exec(warning);
  if (final !== null) {
    const [, kind, seconds, video, stage] = final;
    const origin = stage === 'first seen in final video'
      ? 'Aparece primero en el vídeo final.'
      : 'La captura de este vídeo ya tenía fallos de audio.';
    return `${defectName(kind)} en el segundo ${seconds} del vídeo ${video}. ${origin}`;
  }
  return warning;
}

export function audioDefectLines(warnings: readonly string[]): string[] {
  return warnings.filter((warning) => CAPTURE.test(warning) || FINAL.test(warning)).map(describeWarning);
}

export function warningsOfVideo(warnings: readonly string[], video: string): string[] {
  return warnings.filter((warning) => {
    const capturedFor = CAPTURE.exec(warning)?.[6]?.split(', ');
    const final = FINAL.exec(warning)?.[3];
    return (capturedFor?.includes(video) ?? true) && (final === undefined || final === video);
  });
}
