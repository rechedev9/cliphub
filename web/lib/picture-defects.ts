const PICTURE = /^segment (\S+) picture (frozen|black) for (\d+\.\d+)s from (\d+\.\d+)s /;

export function describePictureWarning(warning: string): string {
  const match = PICTURE.exec(warning);
  if (match === null) return warning;
  const [, segment, kind, length, start] = match;
  const seconds = Number(length).toFixed(1);
  const from = Number(start).toFixed(1);
  return kind === 'black'
    ? `La captura de ${segment} sale en negro durante ${seconds} s, desde su segundo ${from}.`
    : `La captura de ${segment} se queda congelada durante ${seconds} s, desde su segundo ${from}.`;
}

export function pictureDefectLines(warnings: readonly string[]): string[] {
  return warnings.filter((warning) => PICTURE.test(warning)).map(describePictureWarning);
}
