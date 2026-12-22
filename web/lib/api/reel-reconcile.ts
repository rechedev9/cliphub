import { CAPTURE_REQUIRED_CODE, GENERATE_WORK_ACTIVE_CODE, PLAN_READY_STATUSES, SERVICE_UNAVAILABLE_CODE, type EditConfig, type GenerateFailure, type JobStatusView, type VideoStatus, type CaptureProgress } from './types.ts';
import { CHANGE_NOT_APPLIED_REASON, MISMATCH_REDRIVE_FAILURE_REASON, isCaptureRequired, requiresRecapture } from './failure-reason.ts';
import { editConfigsEqual } from './edit-request.ts';
import { musicChoicesEqual, type MusicChoice } from './reel-music.ts';
import type { EffectiveRenderMusic } from './render-hydration.ts';
import { shortEditNeedsCapture } from '../produce/edit-capture.ts';

export { requiresRecapture } from './failure-reason.ts';

/** Pure reel next-step: job + render status → UI view and one idempotent action. */

/** Render-variant lifecycle as the orchestrator reports it; 'none' = not started. */
export type RenderStatus =
  | 'none'
  | 'queued'
  | 'rendering'
  | 'ready'
  /** Legacy: QA warnings no longer hold a render; treated exactly like ready. */
  | 'review_required'
  | 'failed';

/** The one pipeline step to issue this tick (idempotent against server state). */
export type ReelAction = 'record' | 'render' | 'none';

/** Statuses that may already have render state. Earlier ones are a guaranteed 404. */
const RENDER_STATE_STATUSES = new Set<string>(['recorded', 'composing', 'composed', 'review_required', 'done', 'failed']);

/** True once a render GET can return something other than 404. */
export function canHaveRenderState(status: string): boolean {
  return RENDER_STATE_STATUSES.has(status);
}

/**
 * Failed reels stay on the poll so a retry is not stuck on FALLO, and so does a ready reel waiting on a change,
 * so its notice drops once the change lands. Any other ready reel leaves once its MP4 URL is wired: the render
 * GET can report `ready` a tick before the artifact names, and nothing else would ever fetch them.
 */
export function shouldReconcileVideoStatus(video: { status: VideoStatus; downloadUrl?: string; changePending?: true } | undefined): boolean {
  if (video === undefined) return true;
  return video.status !== 'ready' || !video.downloadUrl || video.changePending === true;
}

export type ReconcileInput = {
  jobStatus: string;
  jobFailureReason?: string;
  jobFailureCode?: string;
  renderStatus: RenderStatus;
  renderFailureReason?: string;
  renderWarnings?: string[];
  renderArtifactPrefix?: string;
  /** Live job progress from the job poll; meaningful while recording or composing. */
  captureProgress?: CaptureProgress;
  /** True after POST /record was accepted while the job may still read failed. */
  recordAdmitted?: boolean;
  generateFailure?: GenerateFailure;
};

type JobFacts = Pick<ReconcileInput, 'jobStatus' | 'jobFailureReason' | 'jobFailureCode' | 'captureProgress' | 'generateFailure'>;

export function jobReconcileFacts(job: JobStatusView, generateFailure: GenerateFailure | undefined): JobFacts {
  return {
    jobStatus: job.status,
    jobFailureReason: job.failureReason,
    jobFailureCode: job.failureCode,
    captureProgress: job.captureProgress,
    generateFailure,
  };
}

export type ReelView = {
  status: VideoStatus;
  action: ReelAction;
  /** Set when status is 'failed' and the orchestrator supplied a reason, or with changePending when recording that change failed. */
  failureReason?: string;
  /** Stable orchestrator failure class; only set when the job (not the render) failed. */
  failureCode?: string;
  /** Informational render QA warnings; they never block publication. */
  warnings?: string[];
  /** Immutable revision that produced `warnings`; required for review CAS. */
  reviewArtifactPrefix?: string;
  /** Set when the orchestrator reported progress during capture or editing. */
  captureProgress?: CaptureProgress;
  /** Job is gone; Retry cannot re-drive it. */
  unrecoverable?: true;
  /** The last render, on show while a stored change waits for the click that may record it. */
  changePending?: true;
};

/** Status-poll 404: the orchestrator no longer has this job. */
const ORCHESTRATOR_JOB_GONE_REASON =
  'job no longer available (the local orchestrator may have restarted)';

/** Failed + unrecoverable view when the job 404s. Hide Retry. */
export function unrecoverableJobGoneView(): ReelView {
  return { ...failed(ORCHESTRATOR_JOB_GONE_REASON), unrecoverable: true };
}

/** Consecutive 404s before latching unrecoverable. One miss can be spurious. */
const JOB_GONE_LATCH_TICKS = 2;

/** Latch unrecoverable after enough 404s; below that leave the current view. */
export function viewForJobGone(consecutive404s: number): ReelView | null {
  return consecutive404s >= JOB_GONE_LATCH_TICKS ? unrecoverableJobGoneView() : null;
}

/** Ticks a ready render may report no MP4 name before latching; names can lag ready by one tick. */
const READY_WITHOUT_VIDEO_LATCH_TICKS = 3;

export const READY_WITHOUT_VIDEO_REASON = 'render reported ready but no MP4 exists under the run';

/** Ready with no MP4 name for too long: latch failed+unrecoverable so the poll stops. */
export function viewForReadyWithoutVideo(consecutiveTicks: number): ReelView | null {
  if (consecutiveTicks < READY_WITHOUT_VIDEO_LATCH_TICKS) return null;
  return { ...failed(READY_WITHOUT_VIDEO_REASON), unrecoverable: true };
}

type RenderFacts = Pick<ReconcileInput, 'renderWarnings' | 'renderArtifactPrefix'>;

function readyView(render: RenderFacts): ReelView {
  return {
    status: 'ready',
    action: 'none',
    ...(render.renderWarnings?.length ? { warnings: render.renderWarnings } : {}),
    ...(render.renderArtifactPrefix ? { reviewArtifactPrefix: render.renderArtifactPrefix } : {}),
  };
}

function changePending(render: RenderFacts): ReelView {
  return { ...readyView(render), changePending: true };
}

function changeFailed(render: RenderFacts, failure: GenerateFailure): ReelView {
  const view: ReelView = { ...changePending(render), failureReason: failure.reason };
  if (failure.code) view.failureCode = failure.code;
  return view;
}

/** A latched reel: a page load's refused capture keeps a ready last render on show; any other latch is the failure. */
export function viewForLatch(
  latch: { failureReason: string },
  render: { status: RenderStatus; warnings?: string[]; artifactPrefix?: string },
): ReelView {
  const ready = render.status === 'ready' || render.status === 'review_required';
  if (!ready || latch.failureReason !== CHANGE_NOT_APPLIED_REASON) return failed(latch.failureReason);
  return changePending({ renderWarnings: render.warnings, renderArtifactPrefix: render.artifactPrefix });
}

function failed(reason?: string, code?: string): ReelView {
  const view: ReelView = { status: 'failed', action: 'none' };
  if (reason) view.failureReason = reason;
  if (code) view.failureCode = code;
  return view;
}

type AdmissionBody = { error?: string; code?: string };

/** Shared POST admission mapping. Null keeps the current poll (202/503/work active). */
function viewForAdmission(httpStatus: number, body: AdmissionBody, fallbackReason: string): ReelView | null {
  if (httpStatus === 202 || httpStatus === 200) return null;
  if (httpStatus === 503 || body.code === SERVICE_UNAVAILABLE_CODE) return null;
  if (httpStatus === 409 && body.code === GENERATE_WORK_ACTIVE_CODE) return null;
  if (httpStatus === 409 && body.code === CAPTURE_REQUIRED_CODE) return failed(CHANGE_NOT_APPLIED_REASON);
  if (httpStatus === 404) return unrecoverableJobGoneView();
  return failed(body.error || fallbackReason);
}

/** HTTP POST /record (generate) result → reel view. */
export function viewForRecordAdmission(httpStatus: number, body: AdmissionBody = {}): ReelView | null {
  return viewForAdmission(httpStatus, body, 'failed to start recording');
}

/** HTTP POST /renders/{variant} result → reel view. */
export function viewForRenderAdmission(httpStatus: number, body: AdmissionBody = {}): ReelView | null {
  return viewForAdmission(httpStatus, body, 'failed to start rendering');
}

/** A durable, retryable rejection (e.g. capture unconfigured): neither transient nor job-gone. */
export function isDurableAdmissionFailure(
  view: ReelView | null,
): view is ReelView & { status: 'failed'; failureReason: string } {
  return view !== null && view.status === 'failed' && view.unrecoverable !== true && view.failureReason !== undefined;
}

/** How long an accepted /generate holds off re-POSTs while the worker has not picked it up yet. */
export const RECORD_ADMISSION_GRACE_MS = 30_000;

const PRE_CAPTURE_STATUSES: ReadonlySet<string> = new Set(
  [...PLAN_READY_STATUSES].filter((status) => status !== 'recording' && status !== 'composing'),
);

/**
 * True while an accepted /generate should still count as admitted: the job may
 * read its pre-capture status until the worker dequeues the task.
 */
export function recordAdmissionPending(input: { jobStatus: string; admittedAt: number; now: number }): boolean {
  return PRE_CAPTURE_STATUSES.has(input.jobStatus) && input.now - input.admittedAt < RECORD_ADMISSION_GRACE_MS;
}

/** Retry drive: never re-POST record while capture is already running. */
export function retryReelAction(input: {
  jobStatus: string;
  renderStatus: RenderStatus;
  renderFailureReason?: string;
  fullDemo?: boolean;
}): ReelAction {
  if (input.jobStatus === 'recording') return 'none';
  if (input.jobStatus === 'failed') return 'record';
  if (input.renderStatus === 'failed') {
    // Older Full Demo releases lost frames during muxing, then persisted this
    // generic error. Re-enter the per-round reuse check on explicit retry so
    // complete captures are skipped and only short rounds are replaced.
    const legacyFullDemoFrames = input.fullDemo && input.renderFailureReason ===
      'full_demo_output_invalid: delivered video differs from 1080p60 H.264 or canonical frame count';
    return legacyFullDemoFrames || requiresRecapture(input.renderFailureReason) ? 'record' : 'render';
  }
  return 'none';
}

/** Capture-time bits: a ready render that disagrees must not be this reel. */
function captureContractMatches(intentEdit: EditConfig, renderEdit: EditConfig | undefined): boolean {
  if (!renderEdit) return false;
  return intentEdit.matchRecap === renderEdit.matchRecap && intentEdit.nativeHud === renderEdit.nativeHud &&
    (intentEdit.capture120Fps === true) === (renderEdit.capture120Fps === true) &&
    (intentEdit.victimReplay === true) === (renderEdit.victimReplay === true);
}

function selectionMatches(
  intentEdit: EditConfig,
  intentSegmentIds: readonly string[] | undefined,
  renderSegmentIds: readonly string[] | undefined,
): boolean {
  // A recap expands its empty UI selection to every round in the durable plan.
  if (intentEdit.matchRecap) return true;
  if (!intentSegmentIds || !renderSegmentIds || intentSegmentIds.length !== renderSegmentIds.length) return false;
  return intentSegmentIds.every((id, index) => id === renderSegmentIds[index]);
}

/** Render-time mix: same capture can still need a new encode. */
function renderDeliveryMatches(
  intentEdit: EditConfig,
  renderEdit: EditConfig | undefined,
  intentMusic: MusicChoice,
  renderMusic: MusicChoice | undefined,
): boolean {
  if (!renderEdit || !editConfigsEqual(intentEdit, renderEdit)) return false;
  if (!renderMusic) return !intentMusic.songId;
  return musicChoicesEqual(intentMusic, renderMusic);
}

type RenderIdentity = Pick<DecideReelReconcileInput, 'intentEdit' | 'renderEdit' | 'intentSegmentIds' | 'renderSegmentIds' | 'intentMusic' | 'renderMusic'>;

export function renderMatchesIntent(input: RenderIdentity): boolean {
  return captureContractMatches(input.intentEdit, input.renderEdit) &&
    selectionMatches(input.intentEdit, input.intentSegmentIds, input.renderSegmentIds) &&
    renderDeliveryMatches(input.intentEdit, input.renderEdit, input.intentMusic ?? {}, input.renderMusic);
}

export function musicChoiceFromEffective(music: EffectiveRenderMusic | undefined): MusicChoice | undefined {
  if (!music) return undefined;
  if (music.mode === 'clean') return {};
  return { songId: music.songId, musicVolume: music.musicVolume, gameVolume: music.gameVolume };
}

/** The mismatching revision a reel already re-drove `record` from. */
export type RedrivenRevision = { artifactPrefix?: string };

/**
 * Next step for a ready/review render that disagrees with the intent: re-drive
 * once per explicit user action, wait while that revision is still current, and
 * fail once a different revision still mismatches (the backend ignored the intent).
 */
export type MismatchRedrive = 'drive' | 'wait' | 'fail';

export type ReelReconcileDecision = {
  view: ReelView;
  adoptEffective: boolean;
  /** Present only when the ready/review render mismatched the intent. */
  mismatchRedrive?: MismatchRedrive;
};

export type DecideReelReconcileInput = ReconcileInput & {
  intentEdit: EditConfig;
  renderEdit?: EditConfig;
  intentSegmentIds?: readonly string[];
  renderSegmentIds?: readonly string[];
  intentMusic?: MusicChoice;
  renderMusic?: MusicChoice;
  /** Revision this reel already re-drove from since the last explicit user action. */
  redrivenRevision?: RedrivenRevision;
  /** An explicit user action since the page loaded asked for this reel; a page load alone never sets it. */
  userAsked?: boolean;
};

/** Whether matching the intent records with CS2, as the record worker's reuse decides; a Full Demo or recap plan counts as yes. */
function mismatchNeedsCapture(input: DecideReelReconcileInput): boolean {
  const { intentEdit, renderEdit } = input;
  if (!renderEdit || intentEdit.fullDemo || renderEdit.fullDemo || intentEdit.matchRecap || renderEdit.matchRecap) return true;
  // Both sides are renders of one variant, so its preset HUD cancels out.
  return shortEditNeedsCapture(
    { playIds: input.renderSegmentIds ?? [], hudMode: undefined, edit: renderEdit },
    { playIds: input.intentSegmentIds ?? [], hudMode: undefined, edit: intentEdit },
  );
}

function mismatchDecision(input: DecideReelReconcileInput): ReelReconcileDecision {
  const previous = input.redrivenRevision;
  if (previous === undefined) {
    // A page load is no user action: it never opens CS2 to apply a stored change.
    if (!input.userAsked && mismatchNeedsCapture(input)) return { view: changePending(input), adoptEffective: false };
    return { view: { status: 'queued', action: 'record' }, adoptEffective: false, mismatchRedrive: 'drive' };
  }
  if (previous.artifactPrefix === input.renderArtifactPrefix) {
    const waiting: ReelView = { status: 'queued', action: 'none' };
    const view = input.generateFailure ? changeFailed(input, input.generateFailure) : waiting;
    return { view, adoptEffective: false, mismatchRedrive: 'wait' };
  }
  return { view: failed(MISMATCH_REDRIVE_FAILURE_REASON), adoptEffective: false, mismatchRedrive: 'fail' };
}

/** The job moved on from this render; a page load's task refused for a capture keeps the render on show. */
function jobOverRender(input: DecideReelReconcileInput): ReelReconcileDecision {
  const refused = input.jobStatus === 'failed' && !input.userAsked && isCaptureRequired(input.jobFailureReason);
  return { view: refused ? changePending(input) : deriveReelView({ ...input, renderStatus: 'none' }), adoptEffective: false };
}

/** Reconcile a local reel intent with the durable variant and capture facts. */
export function decideReelReconcile(input: DecideReelReconcileInput): ReelReconcileDecision {
  const ours =
    captureContractMatches(input.intentEdit, input.renderEdit) &&
    selectionMatches(input.intentEdit, input.intentSegmentIds, input.renderSegmentIds);
  const readyOrReview = input.renderStatus === 'ready' || input.renderStatus === 'review_required';
  if (!ours && readyOrReview) {
    if (input.jobStatus === 'recording' || input.jobStatus === 'failed') return jobOverRender(input);
    return mismatchDecision(input);
  }
  const delivery = renderDeliveryMatches(
    input.intentEdit,
    input.renderEdit,
    input.intentMusic ?? {},
    input.renderMusic,
  );
  if (ours && readyOrReview && !delivery) {
    if (input.jobStatus === 'recording' || input.jobStatus === 'failed') return jobOverRender(input);
    // The single current recording may belong to another variant. Generate
    // validates it server-side and either reuses it or recaptures from the DEM.
    return mismatchDecision(input);
  }
  return {
    view: deriveReelView(input),
    adoptEffective: ours && delivery && readyOrReview,
  };
}

export function deriveReelView(input: ReconcileInput): ReelView {
  const { jobStatus, jobFailureReason, jobFailureCode, renderStatus, renderFailureReason, captureProgress, recordAdmitted } = input;

  // A finished render is terminal even if the job later fails. QA warnings
  // are informational: they ride along but never hold the reel back.
  if (renderStatus === 'ready' || renderStatus === 'review_required') return readyView(input);
  const rendering = renderStatus === 'queued' || renderStatus === 'rendering';
  if (input.generateFailure && !rendering) return failed(input.generateFailure.reason, input.generateFailure.code);
  // The caller drops recordAdmitted once the job moved on or the grace ran out.
  if (recordAdmitted && !rendering) {
    return { status: 'recording', action: 'none' };
  }
  if (jobStatus === 'failed') {
    // Non-reusable capture: re-drive record instead of staying failed.
    if (requiresRecapture(jobFailureReason)) {
      return { status: 'queued', action: 'record' };
    }
    return failed(jobFailureReason, jobFailureCode);
  }
  if (renderStatus === 'failed') {
    // Stale capture: re-record. The worker clears this failed state after recapture.
    if (requiresRecapture(renderFailureReason)) {
      return { status: 'queued', action: 'record' };
    }
    return failed(renderFailureReason);
  }
  if (rendering) {
    return captureProgress
      ? { status: 'composing', action: 'none', captureProgress }
      : { status: 'composing', action: 'none' };
  }

  // renderStatus === 'none': decide the next step from the job's own progress.
  switch (jobStatus) {
    case 'recording':
      // Omit captureProgress when the poll has not reported segments yet.
      return captureProgress
        ? { status: 'recording', action: 'none', captureProgress }
        : { status: 'recording', action: 'none' };
    case 'parsed':
      return { status: 'queued', action: 'record' };
    case 'recorded':
    case 'composed':
    case 'done':
      // A job-level recorded state says only that some capture exists. Let the
      // generate endpoint validate the exact Short/Full Demo capture contract.
      return { status: 'queued', action: 'record' };
    case 'composing':
      return captureProgress
        ? { status: 'composing', action: 'none', captureProgress }
        : { status: 'composing', action: 'none' };
    default:
      // queued / scanning / scanned / parsing / unknown: not yet drivable as a reel.
      return { status: 'queued', action: 'none' };
  }
}
