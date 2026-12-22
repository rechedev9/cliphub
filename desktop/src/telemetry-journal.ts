import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ALLOWED_FUNNEL_NAMES,
  ALLOWED_FUNNEL_OUTCOMES,
  TelemetryClient,
  type TelemetryErrorInput,
  type TelemetryFunnelInput,
  type TelemetrySpanInput,
} from './telemetry-client.ts';

const CURSOR_SCHEMA_VERSION = 2;
const POLL_INTERVAL_MS = 10_000;
const MAX_READ_BYTES = 1 << 20;

const ALLOWED_STAGES = new Set([
  'parse', 'record', 'render', 'compose', 'batch', 'http', 'worker',
  'tactical', 'stream_acquire', 'editor', 'short', 'unknown',
]);
const ALLOWED_SPAN_STAGES = new Set(['worker', 'unknown']);
const ALLOWED_CLASSES = new Set([
  'parse:demo', 'scan:roster', 'analyze:anticheat', 'analyze:tactical',
  'record:demo', 'compose:final', 'render:variant', 'render:stream-clip',
  'stream:acquire', 'render:timeline', 'interrupted', 'not_found',
  'auth_required', 'unavailable', 'blocked', 'too_large', 'not_playable', 'error',
  'demo_unreadable', 'demo_incompatible', 'pov_demo', 'map_uncalibrated', 'write_artifact', 'tactical_internal',
  'file_error', 'corrupt', 'target_not_found', 'parse_failed',
  'capture_incompatible', 'capture_stalled', 'steam_not_running', 'cs2_running', 'capture_picture_invalid', 'unplayable_start', 'record_failed', 'rhythm_failed', 'parse_timeout',
  'render_failed', 'stage_failed', 'write_plan', 'ffmpeg_failed',
  'worker_job_unavailable', 'holder_job_unavailable', 'cancelled', 'unknown',
]);
const ALLOWED_SPAN_NAMES = new Set([
  'parse:demo', 'scan:roster', 'analyze:anticheat', 'analyze:tactical',
  'record:demo', 'compose:final', 'render:variant', 'render:stream-clip',
  'stream:acquire', 'render:timeline', 'unknown',
]);
const ALLOWED_RESULTS = new Set(['ok', 'error', 'timeout', 'cancelled']);

interface JournalCursor {
  identity: string;
  offset: number;
}

interface JournalCursors {
  schemaVersion: typeof CURSOR_SCHEMA_VERSION;
  errors: JournalCursor;
  spans: JournalCursor;
  funnel?: JournalCursor;
}

export interface TelemetryJournalOptions {
  client: TelemetryClient;
  errorJournalPath: string;
  spanJournalPath: string;
  funnelJournalPath?: string;
  cursorPath: string;
  log: (message: string) => void;
}

/** Imports structured errors; the client filters diagnostic messages before queuing. */
export class TelemetryJournal {
  private readonly client: TelemetryClient;
  private readonly errorJournalPath: string;
  private readonly spanJournalPath: string;
  private readonly funnelJournalPath: string;
  private readonly cursorPath: string;
  private readonly log: (message: string) => void;
  private timer: NodeJS.Timeout | null = null;
  private libraryAway = false;
  private cursors: JournalCursors;
  private persistedCursors: string | null = null;

  constructor(options: TelemetryJournalOptions) {
    this.client = options.client;
    this.errorJournalPath = options.errorJournalPath;
    this.spanJournalPath = options.spanJournalPath;
    this.funnelJournalPath = options.funnelJournalPath ?? path.join(path.dirname(options.spanJournalPath), 'funnel.jsonl');
    this.cursorPath = options.cursorPath;
    this.log = options.log;
    this.cursors = this.loadCursors();
  }

  followLibrary(available: boolean): void {
    if (!available) {
      this.stop();
      this.libraryAway = true;
      return;
    }
    if (!this.libraryAway) return;
    this.libraryAway = false;
    this.cursors.errors = cursorInLibrary(this.errorJournalPath, this.cursors.errors);
    this.cursors.spans = cursorInLibrary(this.spanJournalPath, this.cursors.spans);
    if (this.cursors.funnel !== undefined) this.cursors.funnel = cursorInLibrary(this.funnelJournalPath, this.cursors.funnel);
    this.start();
  }

  start(): void {
    if (this.timer !== null || this.libraryAway) return;
    this.poll();
    this.timer = setInterval(() => this.poll(), POLL_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Prevents events written before acknowledgement from crossing the boundary. */
  discardPending(): void {
    this.cursors.errors = cursorAtEnd(this.errorJournalPath);
    this.cursors.spans = cursorAtEnd(this.spanJournalPath);
    this.cursors.funnel = cursorAtEnd(this.funnelJournalPath);
    this.persistCursors();
  }

  poll(): void {
    try {
      const status = this.client.status();
      const diagnosticsEligible = status.available && status.enabled && status.noticeAcknowledged;
      const usageEligible = status.available && status.usageEnabled && status.noticeAcknowledged;
      if (!diagnosticsEligible && !usageEligible) {
        this.discardPending();
        return;
      }
      const errors: TelemetryErrorInput[] = [];
      const spans: TelemetrySpanInput[] = [];
      const funnel: TelemetryFunnelInput[] = [];
      const errorCursor = diagnosticsEligible
        ? readCompleteLines(this.errorJournalPath, this.cursors.errors, (line) => {
          const event = parseErrorLine(line);
          if (event === null) return;
          errors.push({
            component: 'orchestrator',
            name: 'pipeline.error',
            stage: event.stage,
            class: event.class,
            occurredAt: event.time,
            message: event.message,
            jobID: event.jobID,
          });
        })
        : cursorAtEnd(this.errorJournalPath);
      const spanCursor = diagnosticsEligible
        ? readRotatingLines(this.spanJournalPath, this.cursors.spans, (line) => {
          const span = parseSpanLine(line);
          if (span === null) return;
          spans.push({
            component: 'orchestrator',
            name: span.name,
            stage: span.stage,
            outcome: span.result,
            durationMS: span.durationMS,
            occurredAt: span.time,
          });
        })
        : cursorAtEnd(this.spanJournalPath);
      const currentFunnelCursor = this.cursors.funnel ?? cursorAtEnd(this.funnelJournalPath);
      const funnelCursor = usageEligible
        ? readRotatingLines(this.funnelJournalPath, currentFunnelCursor, (line) => {
          const event = parseFunnelLine(line);
          if (event === null) return;
          funnel.push({
            component: 'orchestrator',
            name: event.name,
            outcome: event.outcome,
            occurredAt: event.time,
          });
        })
        : cursorAtEnd(this.funnelJournalPath);
      this.client.recordBatch(errors, spans, funnel);
      this.cursors.errors = errorCursor;
      this.cursors.spans = spanCursor;
      this.cursors.funnel = funnelCursor;
      this.persistCursors();
    } catch (error) {
      this.log(`[telemetry] local journal cursor deferred: ${String(error)}\n`);
    }
  }

  private loadCursors(): JournalCursors {
    try {
      const value: unknown = JSON.parse(fs.readFileSync(this.cursorPath, 'utf8'));
      if (isRecord(value)
        && value.schemaVersion === CURSOR_SCHEMA_VERSION
        && isJournalCursor(value.errors)
        && isJournalCursor(value.spans)) {
        return {
          schemaVersion: CURSOR_SCHEMA_VERSION,
          errors: value.errors,
          spans: value.spans,
          funnel: isJournalCursor(value.funnel) ? value.funnel : cursorAtEnd(this.funnelJournalPath),
        };
      }
    } catch {
      // First boot starts at the current end, never at historical diagnostics.
    }
    return {
      schemaVersion: CURSOR_SCHEMA_VERSION,
      errors: cursorAtEnd(this.errorJournalPath),
      spans: cursorAtEnd(this.spanJournalPath),
      funnel: cursorAtEnd(this.funnelJournalPath),
    };
  }

  private persistCursors(): void {
    const serialized = `${JSON.stringify(this.cursors)}\n`;
    // Polling an idle journal must not replace a file every ten seconds.
    // Only remember successful writes so a failed publication is retried.
    if (serialized === this.persistedCursors) return;
    fs.mkdirSync(path.dirname(this.cursorPath), { recursive: true, mode: 0o700 });
    const temporary = `${this.cursorPath}.${process.pid}.${randomUUID()}.tmp`;
    fs.writeFileSync(temporary, serialized, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.renameSync(temporary, this.cursorPath);
      this.persistedCursors = serialized;
    } catch (error) {
      try {
        fs.rmSync(temporary, { force: true });
      } catch {
        // Preserve the original persistence error.
      }
      throw error;
    }
  }
}

function readRotatingLines(
  currentPath: string,
  cursor: JournalCursor,
  handle: (line: string) => void,
): JournalCursor {
  // Rotation history matters only after the current file's identity changes.
  const current = fileSnapshot(currentPath);
  if (current?.identity === cursor.identity) return readCompleteLines(currentPath, cursor, handle);
  const paths = [4, 3, 2, 1].map((generation) => `${currentPath}.${generation}`).concat(currentPath);
  const snapshots = paths.map(fileSnapshot);
  const cursorIndex = snapshots.findIndex((snapshot) => snapshot?.identity === cursor.identity);
  if (cursorIndex < 0) return readCompleteLines(currentPath, cursor, handle);

  let nextCursor = cursor;
  for (let index = cursorIndex; index < paths.length; index++) {
    const snapshot = snapshots[index];
    if (snapshot === null) continue;
    nextCursor = readCompleteLines(
      paths[index],
      index === cursorIndex ? cursor : { identity: 'missing', offset: 0 },
      handle,
    );
    if (nextCursor.offset < snapshot.size) return nextCursor;
  }
  return nextCursor;
}

function readCompleteLines(filePath: string, cursor: JournalCursor, handle: (line: string) => void): JournalCursor {
  let descriptor: number | null = null;
  try {
    descriptor = fs.openSync(filePath, 'r');
    const stat = fs.fstatSync(descriptor);
    const identity = fileIdentity(stat);
    const requestedOffset = cursor.identity === identity ? cursor.offset : 0;
    const offset = requestedOffset > stat.size ? 0 : requestedOffset;
    const length = Math.min(MAX_READ_BYTES, stat.size - offset);
    if (length <= 0) return { identity, offset };
    const buffer = Buffer.allocUnsafe(length);
    const read = fs.readSync(descriptor, buffer, 0, length, offset);
    const text = buffer.subarray(0, read).toString('utf8');
    const lastNewline = text.lastIndexOf('\n');
    if (lastNewline < 0) {
      // A malformed line larger than the bounded reader must not pin the cursor.
      return read === MAX_READ_BYTES ? { identity, offset: offset + read } : { identity, offset };
    }
    for (const line of text.slice(0, lastNewline).split('\n')) {
      const trimmed = line.trim();
      if (trimmed !== '') handle(trimmed);
    }
    return {
      identity,
      offset: offset + Buffer.byteLength(text.slice(0, lastNewline + 1), 'utf8'),
    };
  } catch (error) {
    if (isMissingFile(error)) return { identity: 'missing', offset: 0 };
    throw error;
  } finally {
    if (descriptor !== null) fs.closeSync(descriptor);
  }
}

function cursorInLibrary(filePath: string, cursor: JournalCursor): JournalCursor {
  return fileSnapshot(filePath)?.identity === cursor.identity ? cursor : cursorAtEnd(filePath);
}

function cursorAtEnd(filePath: string): JournalCursor {
  const snapshot = fileSnapshot(filePath);
  return snapshot === null
    ? { identity: 'missing', offset: 0 }
    : { identity: snapshot.identity, offset: snapshot.size };
}

function fileSnapshot(filePath: string): { identity: string; size: number } | null {
  try {
    const stat = fs.statSync(filePath);
    return { identity: fileIdentity(stat), size: stat.size };
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

function fileIdentity(stat: fs.Stats): string {
  return `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
}

function parseErrorLine(line: string): { time: Date; stage: string; class: string; message: string; jobID?: string } | null {
  try {
    const value: unknown = JSON.parse(line);
    if (!isRecord(value) || typeof value.stage !== 'string' || typeof value.class !== 'string') return null;
    const time = parsedDate(value.time);
    return time === null ? null : {
      time,
      stage: allowlisted(value.stage, ALLOWED_STAGES),
      class: allowlisted(value.class, ALLOWED_CLASSES),
      message: typeof value.message === 'string' ? value.message : '',
      jobID: typeof value.job_id === 'string' ? value.job_id : undefined,
    };
  } catch {
    return null;
  }
}

function parseSpanLine(line: string): { time: Date; stage: string; name: string; result: string; durationMS: number } | null {
  try {
    const value: unknown = JSON.parse(line);
    if (!isRecord(value)
      || typeof value.stage !== 'string'
      || typeof value.name !== 'string'
      || typeof value.result !== 'string'
      || typeof value.duration_ms !== 'number'
      || !Number.isFinite(value.duration_ms)) return null;
    const time = parsedDate(value.time);
    return time === null ? null : {
      time,
      stage: allowlisted(value.stage, ALLOWED_SPAN_STAGES),
      name: allowlisted(value.name, ALLOWED_SPAN_NAMES),
      result: allowlisted(value.result, ALLOWED_RESULTS),
      durationMS: value.duration_ms,
    };
  } catch {
    return null;
  }
}

function parseFunnelLine(line: string): { time: Date; name: string; outcome?: string } | null {
  try {
    const value: unknown = JSON.parse(line);
    if (!isRecord(value) || typeof value.name !== 'string' || !ALLOWED_FUNNEL_NAMES.has(value.name)) return null;
    const time = parsedDate(value.time);
    if (time === null) return null;
    const outcome = typeof value.outcome === 'string' && ALLOWED_FUNNEL_OUTCOMES.has(value.outcome)
      ? value.outcome
      : undefined;
    return outcome === undefined ? { time, name: value.name } : { time, name: value.name, outcome };
  } catch {
    return null;
  }
}

function allowlisted(value: string, allowed: ReadonlySet<string>): string {
  return allowed.has(value) ? value : 'unknown';
}

function parsedDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isJournalCursor(value: unknown): value is JournalCursor {
  return isRecord(value)
    && typeof value.identity === 'string'
    && typeof value.offset === 'number'
    && Number.isSafeInteger(value.offset)
    && value.offset >= 0;
}

function isMissingFile(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
