import type { CapturePreflightFinding, CapturePreflightReport } from '../api/capture-preflight.ts';

export type CaptureFix = 'locate-cs2' | 'open-steam' | 'restart-studio' | 'recheck';

export type CaptureWarning = {
  readonly code: string;
  readonly sentence: string;
  readonly detail: string;
};

export type CaptureBlocker = CaptureWarning & { readonly fix: CaptureFix };

export type CaptureGate =
  | { readonly state: 'checking' }
  | { readonly state: 'ready'; readonly warnings: readonly CaptureWarning[] }
  | { readonly state: 'blocked'; readonly blocker: CaptureBlocker; readonly warnings: readonly CaptureWarning[] };

const BLOCKERS: ReadonlyArray<{ readonly code: string; readonly sentence: string; readonly fix: CaptureFix }> = [
  { code: 'cs2_missing', sentence: 'No encuentro CS2', fix: 'locate-cs2' },
  { code: 'hlae_missing', sentence: 'Falta HLAE, el programa con el que grabo', fix: 'restart-studio' },
  { code: 'hlae_hook_missing', sentence: 'HLAE está incompleto', fix: 'restart-studio' },
  { code: 'recorder_unavailable', sentence: 'El grabador de Studio no está disponible', fix: 'restart-studio' },
  { code: 'encoder_ffmpeg_missing', sentence: 'Falta FFmpeg para guardar la grabación', fix: 'restart-studio' },
  { code: 'encoder_unavailable', sentence: 'No puedo codificar el vídeo', fix: 'restart-studio' },
  { code: 'steam_not_running', sentence: 'Steam está cerrado', fix: 'open-steam' },
  { code: 'cs2_running', sentence: 'Cierra CS2 para poder grabar', fix: 'recheck' },
];

const WARNING_SENTENCES: ReadonlyMap<string, string> = new Map([
  ['low_disk_space', 'Queda poco espacio en disco'],
  ['cs2_build_mismatch', 'La demo es de otra versión de CS2'],
  ['cs2_updated_since_boot', 'CS2 se ha actualizado: reinicia Studio'],
]);

function blockerRank(finding: CapturePreflightFinding): number {
  const rank = BLOCKERS.findIndex((blocker) => blocker.code === finding.code);
  return rank === -1 ? BLOCKERS.length : rank;
}

export function captureGate({
  report,
  checking,
  captureNeeded,
  recording,
  hideDiskWarning = false,
}: {
  readonly report: CapturePreflightReport | undefined;
  readonly checking: boolean;
  readonly captureNeeded: boolean;
  readonly recording: boolean;
  readonly hideDiskWarning?: boolean;
}): CaptureGate {
  if (!captureNeeded) return { state: 'ready', warnings: [] };
  if (report === undefined) return checking ? { state: 'checking' } : { state: 'ready', warnings: [] };
  const findings = report.findings.filter((finding) => !(recording && finding.code === 'cs2_running'));
  const warnings = findings
    .filter((finding) => finding.severity === 'warning' && !(hideDiskWarning && finding.code === 'low_disk_space'))
    .map((finding) => ({
      code: finding.code,
      sentence: WARNING_SENTENCES.get(finding.code) ?? finding.title,
      detail: finding.message,
    }));
  const [first] = findings
    .filter((finding) => finding.severity === 'blocker')
    .sort((left, right) => blockerRank(left) - blockerRank(right));
  if (first === undefined) return { state: 'ready', warnings };
  const known = BLOCKERS[blockerRank(first)];
  return {
    state: 'blocked',
    warnings,
    blocker: {
      code: first.code,
      sentence: known?.sentence ?? first.title,
      fix: known?.fix ?? 'recheck',
      detail: first.message,
    },
  };
}
