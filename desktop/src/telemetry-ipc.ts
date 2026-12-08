import { diagnosticLogMessage } from './diagnostic-message.ts';
import type { DiagnosticLogClient } from './diagnostic-log-client.ts';
import {
  ALLOWED_FUNNEL_NAMES,
  ALLOWED_FUNNEL_OUTCOMES,
  type TelemetryClient,
} from './telemetry-client.ts';
import type { TelemetryJournal } from './telemetry-journal.ts';

export const STUDIO_TELEMETRY_EVENT_CHANNEL = 'cliphub:telemetry-event';

// Renderer error codes and the class each one is filed under.
const ERROR_CLASSES = new Map([
  ['route.error', 'exception'],
  ['global.error', 'exception'],
  ['stream_preview.error', 'media_error'],
]);
const SPAN_NAMES = new Set(['navigation.dom_content_loaded', 'navigation.load']);

export type TelemetryEventRequest =
  | { kind: 'error'; name: string; message?: string }
  | { kind: 'span'; name: string; durationMS: number }
  | { kind: 'funnel'; name: string; outcome?: string };

/** The class a parsed renderer error is filed under. */
export function rendererErrorClass(name: string): string {
  return ERROR_CLASSES.get(name) ?? 'exception';
}

/** Fixed event codes and bounded error text, filtered before leaving main. */
export function parseTelemetryEventRequest(value: unknown): TelemetryEventRequest {
  if (!isRecord(value) || typeof value.kind !== 'string') throw new Error('invalid telemetry event');
  if (value.kind === 'error') {
    requireExactKeys(value, 'message' in value ? ['kind', 'name', 'message'] : ['kind', 'name']);
    if (typeof value.name !== 'string' || !ERROR_CLASSES.has(value.name)) throw new Error('invalid telemetry event');
    if ('message' in value && (typeof value.message !== 'string' || value.message.length > 64 * 1024)) throw new Error('invalid telemetry error message');
    return { kind: 'error', name: value.name, ...('message' in value ? { message: diagnosticLogMessage(value.message) } : {}) };
  }
  if (value.kind === 'span') {
    requireExactKeys(value, ['kind', 'name', 'durationMS']);
    if (typeof value.name !== 'string' || !SPAN_NAMES.has(value.name)) throw new Error('invalid telemetry event');
    const durationMS = value.durationMS;
    if (typeof durationMS !== 'number' || !Number.isFinite(durationMS) || durationMS < 0 || durationMS > 86_400_000) {
      throw new Error('invalid telemetry event');
    }
    return { kind: 'span', name: value.name, durationMS };
  }
  if (value.kind === 'funnel') {
    const expected = 'outcome' in value ? ['kind', 'name', 'outcome'] : ['kind', 'name'];
    requireExactKeys(value, expected);
    if (typeof value.name !== 'string' || !ALLOWED_FUNNEL_NAMES.has(value.name)) {
      throw new Error('invalid telemetry event');
    }
    if ('outcome' in value && (typeof value.outcome !== 'string' || !ALLOWED_FUNNEL_OUTCOMES.has(value.outcome))) {
      throw new Error('invalid telemetry event');
    }
    return 'outcome' in value && typeof value.outcome === 'string'
      ? { kind: 'funnel', name: value.name, outcome: value.outcome }
      : { kind: 'funnel', name: value.name };
  }
  throw new Error('invalid telemetry event');
}

export interface TelemetrySettingsActionDeps {
  client: TelemetryClient;
  journal: TelemetryJournal;
  diagnosticLogs: DiagnosticLogClient | null;
  log: (text: string) => void;
}

export function handleTelemetrySettingsAction(
  request: { action: 'telemetry-status' } | { action: 'telemetry-update'; enabled?: boolean; usageEnabled?: boolean },
  deps: TelemetrySettingsActionDeps,
): unknown {
  if (request.action === 'telemetry-status') {
    return { ...deps.client.status(), logDelivery: deps.diagnosticLogs?.status() };
  }
  const nextEnabled = request.enabled ?? deps.client.status().enabled;
  if (!nextEnabled) {
    deps.diagnosticLogs?.resetConsent(false);
  }
  try {
    if (nextEnabled || request.usageEnabled === true) {
      deps.journal.discardPending();
    }
    const status = deps.client.update({
      ...(request.enabled === undefined ? {} : { enabled: request.enabled }),
      ...(request.usageEnabled === undefined ? {} : { usageEnabled: request.usageEnabled }),
    });
    if (!status.enabled) {
      try {
        deps.journal.discardPending();
      } catch (error) {
        deps.log(`[telemetry] journal cursor reset deferred: ${String(error)}\n`);
      }
      deps.diagnosticLogs?.resetConsent(false);
    } else {
      deps.diagnosticLogs?.resetConsent(true);
      if (request.enabled === true) {
        deps.diagnosticLogs?.record({ source: 'telemetry', event: 'delivery.enabled', message: 'Diagnostic collection enabled' });
      }
    }
    return { ...status, logDelivery: deps.diagnosticLogs?.status() };
  } catch {
    return { error: 'No se pudo guardar la preferencia de diagnósticos.', ok: false };
  }
}

export function recordRendererTelemetryEvent(value: unknown, client: TelemetryClient): { ok: boolean } {
  try {
    const request = parseTelemetryEventRequest(value);
    if (request.kind === 'error') {
      client.recordError({
        component: 'renderer',
        name: request.name,
        stage: 'renderer',
        class: rendererErrorClass(request.name),
        message: request.message,
      });
    } else if (request.kind === 'funnel') {
      client.recordFunnel({
        component: 'renderer',
        name: request.name,
        outcome: request.outcome,
      });
    } else {
      client.recordSpan({
        component: 'renderer',
        name: request.name,
        stage: 'renderer',
        outcome: 'ok',
        durationMS: request.durationMS,
      });
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

function requireExactKeys(value: Record<string, unknown>, expected: string[]): void {
  const keys = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (keys.length !== wanted.length || keys.some((key, index) => key !== wanted[index])) {
    throw new Error('invalid telemetry event');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
