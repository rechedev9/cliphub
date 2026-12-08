import { apiFetch } from './edition-fetch.ts';

export type CapturePreflightStatus = 'ready' | 'warning' | 'blocked';
export type CapturePreflightSeverity = 'blocker' | 'warning';

export type CapturePreflightFinding = {
  readonly code: string;
  readonly severity: CapturePreflightSeverity;
  readonly title: string;
  readonly message: string;
};

export type CapturePreflightCS2Build = {
  readonly build_id?: string;
  readonly client_version?: string;
  readonly patch_version?: string;
  readonly source_revision?: string;
  readonly version_date?: string;
};

export type CapturePreflightCS2 = {
  readonly configured: boolean;
  readonly accessible: boolean;
  readonly running: boolean;
  readonly updated_since_boot: boolean;
  readonly installed_build?: CapturePreflightCS2Build;
};

export type CapturePreflightSteam = {
  readonly supported: boolean;
  readonly running: boolean;
};

export type CapturePreflightHLAE = {
  readonly configured: boolean;
  readonly accessible: boolean;
  readonly hook_dll_present: boolean;
  readonly version?: string;
};

export type CapturePreflightEncoder = {
  readonly ready: boolean;
  readonly probing?: boolean;
  readonly selected_encoder?: string;
  readonly hardware_accelerated: boolean;
  readonly ffmpeg_available: boolean;
  readonly detail?: string;
};

export type CapturePreflightDisk = {
  readonly known: boolean;
  readonly free_bytes?: number;
  readonly required_bytes: number;
  readonly low: boolean;
};

export type CapturePreflightDemoCompatibility = {
  readonly job_id: string;
  readonly checked: boolean;
  readonly mismatch: boolean;
  readonly demo_cs2_build?: number;
  readonly demo_patch_version?: number;
  readonly installed_patch_version?: string;
  readonly installed_client_version?: string;
  readonly installed_build_id?: string;
};

export type CapturePreflightReport = {
  readonly status: CapturePreflightStatus;
  readonly can_launch_capture: boolean;
  readonly checked_at: string;
  readonly cs2: CapturePreflightCS2;
  readonly steam: CapturePreflightSteam;
  readonly hlae: CapturePreflightHLAE;
  readonly encoder: CapturePreflightEncoder;
  readonly disk: CapturePreflightDisk;
  readonly demo_compatibility?: CapturePreflightDemoCompatibility;
  readonly findings: readonly CapturePreflightFinding[];
};

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function field(body: unknown, key: string): unknown {
  return typeof body === 'object' && body !== null ? Reflect.get(body, key) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function asBool(value: unknown): boolean {
  return value === true;
}

function asNonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function projectBuild(raw: unknown): CapturePreflightCS2Build | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const build_id = asString(field(raw, 'build_id'));
  const client_version = asString(field(raw, 'client_version'));
  const patch_version = asString(field(raw, 'patch_version'));
  const source_revision = asString(field(raw, 'source_revision'));
  const version_date = asString(field(raw, 'version_date'));
  if (!build_id && !client_version && !patch_version && !source_revision && !version_date) {
    return undefined;
  }
  return {
    ...(build_id !== undefined ? { build_id } : {}),
    ...(client_version !== undefined ? { client_version } : {}),
    ...(patch_version !== undefined ? { patch_version } : {}),
    ...(source_revision !== undefined ? { source_revision } : {}),
    ...(version_date !== undefined ? { version_date } : {}),
  };
}

function projectFindings(raw: unknown): CapturePreflightFinding[] {
  if (!Array.isArray(raw)) return [];
  const findings: CapturePreflightFinding[] = [];
  for (const item of raw) {
    const code = asString(field(item, 'code'));
    const severityRaw = asString(field(item, 'severity'));
    const title = asString(field(item, 'title'));
    const message = asString(field(item, 'message'));
    if (!code || !title || !message) continue;
    if (severityRaw !== 'blocker' && severityRaw !== 'warning') continue;
    findings.push({ code, severity: severityRaw, title, message });
  }
  return findings;
}

function projectDemoCompatibility(raw: unknown): CapturePreflightDemoCompatibility | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const job_id = asString(field(raw, 'job_id'));
  if (!job_id) return undefined;
  const demo_cs2_build = asNonNegativeInt(field(raw, 'demo_cs2_build'));
  const demo_patch_version = asNonNegativeInt(field(raw, 'demo_patch_version'));
  const installed_patch_version = asString(field(raw, 'installed_patch_version'));
  const installed_client_version = asString(field(raw, 'installed_client_version'));
  const installed_build_id = asString(field(raw, 'installed_build_id'));
  return {
    job_id,
    checked: asBool(field(raw, 'checked')),
    mismatch: asBool(field(raw, 'mismatch')),
    ...(demo_cs2_build !== undefined ? { demo_cs2_build } : {}),
    ...(demo_patch_version !== undefined ? { demo_patch_version } : {}),
    ...(installed_patch_version !== undefined ? { installed_patch_version } : {}),
    ...(installed_client_version !== undefined ? { installed_client_version } : {}),
    ...(installed_build_id !== undefined ? { installed_build_id } : {}),
  };
}

export function projectCapturePreflight(body: unknown): CapturePreflightReport | null {
  if (typeof body !== 'object' || body === null) return null;
  const statusRaw = asString(field(body, 'status'));
  if (statusRaw !== 'ready' && statusRaw !== 'warning' && statusRaw !== 'blocked') return null;
  const canLaunch = field(body, 'can_launch_capture');
  if (typeof canLaunch !== 'boolean') return null;

  const cs2Raw = field(body, 'cs2');
  const steamRaw = field(body, 'steam');
  const hlaeRaw = field(body, 'hlae');
  const encoderRaw = field(body, 'encoder');
  const diskRaw = field(body, 'disk');
  if (
    typeof cs2Raw !== 'object' ||
    cs2Raw === null ||
    typeof steamRaw !== 'object' ||
    steamRaw === null ||
    typeof hlaeRaw !== 'object' ||
    hlaeRaw === null ||
    typeof encoderRaw !== 'object' ||
    encoderRaw === null ||
    typeof diskRaw !== 'object' ||
    diskRaw === null
  ) {
    return null;
  }

  const installedBuild = projectBuild(field(cs2Raw, 'installed_build'));
  const hlaeVersion = asString(field(hlaeRaw, 'version'));
  const selectedEncoder = asString(field(encoderRaw, 'selected_encoder'));
  const encoderDetail = asString(field(encoderRaw, 'detail'));
  const freeBytes = asNonNegativeInt(field(diskRaw, 'free_bytes'));
  const requiredBytes = asNonNegativeInt(field(diskRaw, 'required_bytes')) ?? 0;
  const demoCompatibility = projectDemoCompatibility(field(body, 'demo_compatibility'));

  return {
    status: statusRaw,
    can_launch_capture: canLaunch,
    checked_at: asString(field(body, 'checked_at')) ?? '',
    cs2: {
      configured: asBool(field(cs2Raw, 'configured')),
      accessible: asBool(field(cs2Raw, 'accessible')),
      running: asBool(field(cs2Raw, 'running')),
      updated_since_boot: asBool(field(cs2Raw, 'updated_since_boot')),
      ...(installedBuild !== undefined ? { installed_build: installedBuild } : {}),
    },
    steam: {
      supported: asBool(field(steamRaw, 'supported')),
      running: asBool(field(steamRaw, 'running')),
    },
    hlae: {
      configured: asBool(field(hlaeRaw, 'configured')),
      accessible: asBool(field(hlaeRaw, 'accessible')),
      hook_dll_present: asBool(field(hlaeRaw, 'hook_dll_present')),
      ...(hlaeVersion !== undefined ? { version: hlaeVersion } : {}),
    },
    encoder: {
      ready: asBool(field(encoderRaw, 'ready')),
      ...(asBool(field(encoderRaw, 'probing')) ? { probing: true } : {}),
      ...(selectedEncoder !== undefined ? { selected_encoder: selectedEncoder } : {}),
      hardware_accelerated: asBool(field(encoderRaw, 'hardware_accelerated')),
      ffmpeg_available: asBool(field(encoderRaw, 'ffmpeg_available')),
      ...(encoderDetail !== undefined ? { detail: encoderDetail } : {}),
    },
    disk: {
      known: asBool(field(diskRaw, 'known')),
      ...(freeBytes !== undefined ? { free_bytes: freeBytes } : {}),
      required_bytes: requiredBytes,
      low: asBool(field(diskRaw, 'low')),
    },
    ...(demoCompatibility !== undefined ? { demo_compatibility: demoCompatibility } : {}),
    findings: projectFindings(field(body, 'findings')),
  };
}

export async function fetchCapturePreflight(options?: {
  readonly jobId?: string;
  readonly signal?: AbortSignal;
}): Promise<CapturePreflightReport> {
  const jobId = options?.jobId;
  let path = '/api/capture/preflight';
  if (jobId !== undefined && jobId !== '') {
    if (!UUID_RE.test(jobId)) throw new Error('Partida desconocida.');
    path = `${path}?job_id=${encodeURIComponent(jobId)}`;
  }
  const response = await apiFetch(path, { cache: 'no-store', signal: options?.signal });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errText = typeof body === 'object' && body !== null ? asString(field(body, 'error')) : undefined;
    throw new Error(errText ?? 'No se pudo comprobar el estado de captura.');
  }
  const report = projectCapturePreflight(body);
  if (report === null) throw new Error('La comprobación de captura devolvió un formato no válido.');
  return report;
}
