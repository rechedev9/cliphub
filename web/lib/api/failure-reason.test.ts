// Unit tests for classifying a reel's failureReason into a typed result.
// Run: node --test failure-reason.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_INCOMPATIBLE_PREFIX,
  FAILED_STRIP_LABEL,
  JOB_CAPTURE_FAILURE_MESSAGE,
  JOB_CAPTURE_PICTURE_INVALID_MESSAGE,
  JOB_CAPTURE_STALLED_MESSAGE,
  JOB_CS2_RUNNING_MESSAGE,
  JOB_FAILED_TITLE,
  JOB_GENERIC_FAILURE_MESSAGE,
  JOB_RECAPTURE_FAILURE_MESSAGE,
  JOB_STEAM_NOT_RUNNING_MESSAGE,
  MISMATCH_REDRIVE_FAILURE_REASON,
  POV_DEMO_MESSAGE,
  SILENT_CAPTURE_MESSAGE,
  UNPLAYABLE_START_PREFIX,
  jobFailureTitle,
  parseFailureReason,
  requiresRecapture,
} from './failure-reason.ts';

test('parseFailureReason classifies each reason into its kind and retry hint', () => {
  const cases: Array<{ name: string; reason: string; kind: string; retryCanHelp: boolean; message: RegExp }> = [
    {
      name: 'render mismatch latched by the reconcile loop breaker keeps its own message',
      reason: MISMATCH_REDRIVE_FAILURE_REASON,
      kind: 'render-mismatch',
      retryCanHelp: true,
      message: /no coincide con las jugadas/,
    },
    {
      name: 'a record task a page load sent, refused because applying the change needs CS2, offers Reintentar',
      reason: 'capture_required: applying this change needs a CS2 capture, which only an explicit request starts',
      kind: 'render-mismatch',
      retryCanHelp: true,
      message: /aún no tiene tu último cambio/,
    },
    {
      name: 'a mismatch-looking raw string that is not the latched reason stays generic',
      reason: 'render does not match the intent',
      kind: 'generic',
      retryCanHelp: true,
      message: /No se pudo completar el vídeo/,
    },
    {
      name: 'a refusal of the web proxy asks to reopen Studio instead of the generic text',
      reason: 'local API mutation capability required',
      kind: 'studio-session',
      retryCanHelp: true,
      message: /Cierra Studio, vuelve a abrirlo/,
    },
  ];
  for (const { name, reason, kind, retryCanHelp, message } of cases) {
    const result = parseFailureReason(reason);
    assert.equal(result.kind, kind, name);
    assert.equal(result.retryCanHelp, retryCanHelp, name);
    assert.match(result.message, message, name);
  }
});

test('demo-incompatible reason with a captured clause yields counts and no retry', () => {
  const reason =
    'demo_incompatible: cs2 cannot replay this demo (it was recorded on an older cs2 build); captured 1/16 segments before the failure';
  const result = parseFailureReason(reason);
  assert.equal(result.kind, 'demo-incompatible');
  assert.equal(result.retryCanHelp, false);
  assert.deepEqual(result.counts, { captured: 1, requested: 16 });
  assert.match(result.message, /versión antigua de CS2/);
  assert.match(result.message, /Se capturaron 1 de 16 jugadas/);
});

test('demo-incompatible reason without a captured clause has no counts', () => {
  const reason = 'demo_incompatible: cs2 cannot replay this demo (it was recorded on an older cs2 build)';
  const result = parseFailureReason(reason);
  assert.equal(result.kind, 'demo-incompatible');
  assert.equal(result.retryCanHelp, false);
  assert.equal(result.counts, undefined);
  assert.doesNotMatch(result.message, /Se capturaron/);
});

test('playback-ended demo is demo-incompatible with its own message', () => {
  const reason =
    'demo_incompatible: cs2 cannot replay this demo to the end (playback stops before every protected segment completes); captured 3/16 segments before the failure';
  const result = parseFailureReason(reason);
  assert.equal(result.kind, 'demo-incompatible');
  assert.equal(result.retryCanHelp, false);
  assert.deepEqual(result.counts, { captured: 3, requested: 16 });
  assert.match(result.message, /La demo termina antes/);
  assert.doesNotMatch(result.message, /versión antigua de CS2/);
  assert.match(result.message, /Se capturaron 3 de 16 jugadas/);
});

test('a stalled capture, a missing Steam and a slow render each get their own retryable message', () => {
  const cases: Array<{ reason: string; kind: string; message: RegExp; fullDemo: boolean }> = [
    {
      reason: 'capture_stalled: cs2.exe kept running but made no capture progress for 5m0s',
      kind: 'capture-stalled',
      message: /^CS2 dejó de avanzar \(no empezó a reproducir la demo o se quedó congelado\) y SocialPro Studio lo cerró\. Comprueba que Steam está abierto y reintenta\.$/,
      fullDemo: true,
    },
    {
      reason: 'steam_not_running: CS2 could not reach the Steam client (Steam is not running or not signed in)',
      kind: 'steam-not-running',
      message: /^CS2 no pudo conectar con Steam\. Abre Steam con tu sesión iniciada y reintenta; si ya estaba abierto, ciérralo del todo, vuelve a abrirlo y no ejecutes Steam ni SocialPro Studio como administrador\.$/,
      fullDemo: false,
    },
    {
      reason: 'render_timeout: zv-editor did not finish within 1h47m0s: zv-editor.exe failed: exit status 1',
      kind: 'render-timeout',
      message: /^El vídeo tardó más de lo previsto en este equipo\. Reintenta con Studio en primer plano y sin otros programas pesados\.$/,
      fullDemo: true,
    },
  ];
  for (const { reason, kind, message, fullDemo } of cases) {
    // The Full Demo planner fallback must not swallow these prefixes.
    const result = parseFailureReason(reason, { fullDemo, fullDemoPlannerVersion: 'full-demo-editorial-v1' });
    assert.equal(result.kind, kind, reason);
    assert.equal(result.retryCanHelp, true, reason);
    assert.match(result.message, message, reason);
  }
  assert.equal(jobFailureTitle('capture_stalled: cs2.exe kept running'), FAILED_STRIP_LABEL.capture);
  assert.equal(jobFailureTitle('steam_not_running: CS2 could not reach the Steam client'), FAILED_STRIP_LABEL.capture);
});

test('a failed partida keeps the Steam and stalled-capture guidance without a retry or a delete-the-demo hint', () => {
  const cases = [
    { reason: 'steam_not_running: CS2 could not reach the Steam client (Steam is not running or not signed in)', message: JOB_STEAM_NOT_RUNNING_MESSAGE },
    { reason: 'capture_stalled: cs2.exe kept running but made no capture progress for 5m0s', message: JOB_CAPTURE_STALLED_MESSAGE },
  ];
  for (const { reason, message } of cases) {
    const result = parseFailureReason(reason, { job: true });
    assert.equal(result.message, message, reason);
    assert.equal(result.retryCanHelp, false, reason);
    assert.match(result.message, /Steam/, reason);
    assert.doesNotMatch(result.message, /Elimínala de Partidas|Reintenta|reintenta/, reason);
  }
});

test('generic reasons stay retryable with the diagnostics copy and do not leak internals', () => {
  const cases: Array<{ reason: string | undefined; leaks?: RegExp }> = [
    { reason: undefined },
    { reason: '' },
    { reason: '   ' },
    { reason: 'ffmpeg exited with code 1', leaks: /ffmpeg/ },
    { reason: 'compose failed', leaks: /compose/ },
    { reason: 'editor timed out', leaks: /editor|timed out/ },
    { reason: 'capture POV verification failed: observer drifted before the protected kill', leaks: /POV|HLAE|observer/ },
    { reason: 'capture POV verification failed: HLAE console stopped responding', leaks: /POV|HLAE|observer/ },
    // Outside Full Demo an observer target that stayed unknown is not a POV verification failure.
    {
      reason: 'recorder failed: capture POV verification failed: observer target remained unknown during seg-003',
      leaks: /observer|seg-003/,
    },
  ];
  for (const { reason, leaks } of cases) {
    const name = String(reason);
    const result = parseFailureReason(reason);
    assert.equal(result.kind, 'generic', name);
    assert.equal(result.retryCanHelp, true, name);
    assert.equal(result.counts, undefined, name);
    assert.match(result.message, /No se pudo completar el vídeo/, name);
    assert.match(result.message, /comparte el diagnóstico desde Ajustes/, name);
    if (leaks) assert.doesNotMatch(result.message, leaks, name);
  }
});

test('a non-reusable capture reason is retryable with a Spanish re-record message', () => {
  for (const reason of [
    'recording result capture_mode must be "real"',
    'recording_not_reusable:recording result capture_mode must be "real"',
    'recording result lacks completed POV verification',
    'recording result capture input fingerprint does not match its plan',
    'legacy recording result contains fields from a newer capture contract',
    'recording result publication is pending',
  ]) {
    const result = parseFailureReason(reason);
    assert.equal(result.kind, 'recording-not-reusable', reason);
    assert.equal(result.retryCanHelp, true, reason);
    assert.match(result.message, /no es reutilizable/);
    assert.match(result.message, /volverá a grabar/i);
  }
});

test('a job-level generic failure does not talk about completing a video or retrying', () => {
  for (const reason of [undefined, '', 'scan exploded: bad header', 'ffmpeg exited with code 1']) {
    const result = parseFailureReason(reason, { job: true });
    assert.equal(result.kind, 'generic', reason);
    assert.equal(result.retryCanHelp, false, reason);
    assert.equal(result.message, JOB_GENERIC_FAILURE_MESSAGE, reason);
    assert.doesNotMatch(result.message, /completar el vídeo|Reintenta/);
  }
});

test('a job-level demo-incompatible reason keeps its classified copy', () => {
  const result = parseFailureReason(`${DEMO_INCOMPATIBLE_PREFIX} cs2 cannot replay this demo`, { job: true });
  assert.equal(result.kind, 'demo-incompatible');
  assert.equal(result.retryCanHelp, false);
  assert.match(result.message, /versión antigua de CS2/);
});

// The scan worker wraps the parser's marker, so the failed partida row sees it mid-string.
test('a client-recorded demo asks for the GOTV demo instead of a generic failure', () => {
  const reason = "scan roster: parsing demo: pov_demo: the demo was recorded by a player's client, not by GOTV";
  const result = parseFailureReason(reason, { job: true });
  assert.equal(result.kind, 'pov-demo');
  assert.equal(result.retryCanHelp, false);
  assert.equal(result.message, POV_DEMO_MESSAGE);
  assert.equal(jobFailureTitle(reason), JOB_FAILED_TITLE);
});

test('a demo cut before its first round asks for a full download', () => {
  const reason = 'scan roster: parsing demo: truncated_demo: the demo file is incomplete: the demo stream ends before the first round';
  const result = parseFailureReason(reason, { job: true });
  assert.equal(result.kind, 'truncated-demo');
  assert.equal(result.retryCanHelp, false);
  assert.match(result.message, /incompleta/);
});

// zv-editor's error reaches the card after the stderr tail of the failed render.
test('a silent game capture names the sound settings instead of offering a retry', () => {
  const reason = '[path]: exit status 1: [path] 22:40:51 audio_silent: the program has no measurable audio; approve a muted program or correct its sources';
  for (const context of [{}, { fullDemo: true }, { fullDemo: true, fullDemoPlannerVersion: 'full-demo-editorial-v1' }]) {
    const result = parseFailureReason(reason, context);
    assert.equal(result.kind, 'silent-capture');
    assert.equal(result.retryCanHelp, false);
    assert.equal(result.message, SILENT_CAPTURE_MESSAGE);
  }
  assert.equal(requiresRecapture(reason), false);
  assert.equal(jobFailureTitle(reason), FAILED_STRIP_LABEL.capture);
});

test('observer-target failure explains how to regenerate without leaking the console path', () => {
  const reason =
    'recorder failed: capture POV verification failed: observer target remained unknown during seg-012; check C:\\cs2\\console.log';
  const result = parseFailureReason(reason, { fullDemo: true });
  assert.equal(result.kind, 'pov-verification');
  assert.equal(result.retryCanHelp, false);
  assert.match(result.message, /perdió el POV/);
  assert.match(result.message, /vuelve a preparar la demo/);
  assert.doesNotMatch(result.message, /console\.log|seg-012|C:\\/);
});

test('observer-target drift offers recapture without ruling out a pipeline bug', () => {
  const reason =
    'recorder failed: capture POV verification failed: observer target 76561198307734468 drifted from 76561198386265483 during seg-001; check CS2 console.log';
  const result = parseFailureReason(reason, { fullDemo: true });
  assert.equal(result.kind, 'capture-flake');
  assert.equal(result.retryCanHelp, true);
  assert.match(result.message, /perdió el POV/);
  assert.doesNotMatch(result.message, /No es un error de pipeline/);
  assert.match(result.message, /diagnóstico/);
  assert.doesNotMatch(result.message, /console\.log|76561198307734468|seg-001/);
});

test('observer mismatch before record-start is the same capture flake', () => {
  const reason =
    'recorder failed: capture POV verification failed: observer target 76561198000000001 does not match 76561198386265483 before record-start-seg-001';
  const result = parseFailureReason(reason);
  assert.equal(result.kind, 'capture-flake');
  assert.equal(result.retryCanHelp, true);
});

test('Full Demo respawn acquisition requires a fresh plan, not the same retry', () => {
  for (const reason of [
    'recorder failed: observer target 76561199440218013 does not match 76561198386265483 before record-start-round-004',
    'recorder failed: pov_acquisition_failed: observer did not settle for round-004 after 600 frames',
    'full_demo_plan_stale: Full Demo requires a new plan',
  ]) {
    const result = parseFailureReason(reason, { fullDemo: true });
    assert.equal(result.kind, 'pov-acquisition');
    assert.equal(result.retryCanHelp, false);
    assert.match(result.message, /Vuelve a preparar el vídeo/);
    assert.doesNotMatch(result.message, /765611|600 frames|round-004|No es un error de pipeline/);
  }
});

test('a legacy failed Full Demo needs reapproval even when its last error was generic', () => {
  const result = parseFailureReason('capture failed', { fullDemo: true, fullDemoPlannerVersion: 'full-demo-editorial-v1' });
  assert.equal(result.kind, 'pov-acquisition');
  assert.equal(result.retryCanHelp, false);
});

test('native unknown-mode wording remains actionable and sanitized', () => {
  const result = parseFailureReason('pov_contract_failed: observer target or first-person mode unknown during round-003', { fullDemo: true });
  assert.equal(result.kind, 'pov-verification');
  assert.equal(result.retryCanHelp, false);
});

test('the exported prefix is the exact orchestrator token', () => {
  assert.equal(DEMO_INCOMPATIBLE_PREFIX, 'demo_incompatible:');
  assert.equal(UNPLAYABLE_START_PREFIX, 'unplayable_start:');
});

test('unplayable-start is not retryable and tells the user not to relaunch CS2', () => {
  const result = parseFailureReason('unplayable_start: CS2 crashed rewinding playdemo to tick 0');
  assert.equal(result.kind, 'unplayable-start');
  assert.equal(result.retryCanHelp, false);
  assert.match(result.message, /No relances CS2/);
  assert.match(result.message, /tick 0/);
});

test('a job-level capture failure explains the capture and does not promise a retry', () => {
  const reason = 'recorder failed: observer target drifted from 76561198305036904 during seg-003';
  const result = parseFailureReason(reason, { job: true });
  assert.equal(result.kind, 'capture-flake');
  assert.equal(result.retryCanHelp, false);
  assert.equal(result.message, JOB_CAPTURE_FAILURE_MESSAGE);
  assert.doesNotMatch(result.message, /Reintentar/);
  assert.equal(jobFailureTitle(reason), FAILED_STRIP_LABEL.capture);
  // The same reason on a reel keeps its retry copy: that card has a retry button.
  assert.equal(parseFailureReason(reason).retryCanHelp, true);
});

test('a job-level stale capture asks for a recapture without claiming the POV was lost', () => {
  const reason = 'recording_not_reusable: full_demo_capture_incomplete: round-006: clip has 1909 frames';
  const result = parseFailureReason(reason, { job: true });
  assert.equal(result.kind, 'recording-not-reusable');
  assert.equal(result.retryCanHelp, false);
  assert.equal(result.message, JOB_RECAPTURE_FAILURE_MESSAGE);
  assert.doesNotMatch(result.message, /POV/);
  assert.equal(jobFailureTitle(reason), FAILED_STRIP_LABEL.capture);
});

test('a job-level failure that is not a capture keeps the processing title', () => {
  assert.equal(jobFailureTitle('scan exploded: bad header'), JOB_FAILED_TITLE);
  assert.equal(jobFailureTitle(undefined), JOB_FAILED_TITLE);
});

test('a job the user cancelled after it stopped advancing says so and offers a retry', () => {
  const reason = 'cancelled: the user cancelled work that had stopped making progress';
  const reel = parseFailureReason(reason);
  assert.equal(reel.kind, 'cancelled');
  assert.equal(reel.retryCanHelp, true);
  assert.match(reel.message, /Cancelaste/);
  const job = parseFailureReason(reason, { job: true });
  assert.equal(job.kind, 'cancelled');
  assert.match(job.message, /Cancelaste/);
  assert.doesNotMatch(job.message, /Reintenta/);
});

test('work a restart interrupted says Studio closed and never blames the demo', () => {
  const reasons = [
    'interrupted: the orchestrator restarted before render completed',
    'interrupted: the orchestrator restarted mid-recording',
    'interrupted: the orchestrator restarted before the editor render completed',
  ];
  for (const reason of reasons) {
    const reel = parseFailureReason(reason);
    assert.equal(reel.kind, 'interrupted', reason);
    assert.equal(reel.message, 'Studio se cerró durante el render. Reintenta.', reason);
    assert.equal(reel.retryCanHelp, true, reason);

    const job = parseFailureReason(reason, { job: true });
    assert.equal(job.kind, 'interrupted', reason);
    assert.match(job.message, /^Studio se cerró/, reason);
    assert.match(job.message, /la demo está bien/, reason);
    assert.doesNotMatch(job.message, /Elimínala/, reason);
    assert.notEqual(jobFailureTitle(reason), JOB_FAILED_TITLE, reason);
  }
});

test('recorder exit 6 asks for a Studio restart to fetch the new HLAE, with no plain retry', () => {
  const reasons = [
    'capture_incompatible: HLAE no longer matches the installed CS2 build',
    'zv-recorder.exe failed: exit status 6: error: HLAE hook crashed with a native error dialog ("Error - AfxHookSource2")',
  ];
  for (const reason of reasons) {
    for (const context of [{}, { job: true }, { fullDemo: true }]) {
      const failure = parseFailureReason(reason, context);
      assert.equal(failure.kind, 'capture-incompatible', reason);
      assert.equal(failure.message, 'CS2 se actualizó. Reinicia Studio para descargar HLAE nuevo.', reason);
      assert.equal(failure.retryCanHelp, false, reason);
    }
    assert.equal(jobFailureTitle(reason), FAILED_STRIP_LABEL.capture, reason);
  }
});

test('cs2 already running tells the user to close CS2 and is retryable on reels', () => {
  const reasons = [
    'cs2.exe is already running; close it before recording',
    'cs2.exe is already running; close it before starting an HLAE capture',
    'recorder failed: cs2.exe is already running; close it before recording',
    'cs2_running: close cs2.exe before recording',
  ];
  for (const reason of reasons) {
    for (const context of [{}, { fullDemo: true, fullDemoPlannerVersion: 'full-demo-editorial-v1' }]) {
      const reel = parseFailureReason(reason, context);
      assert.equal(reel.kind, 'cs2-running', reason);
      assert.equal(reel.retryCanHelp, true, reason);
      assert.match(reel.message, /^Cierra CS2 para grabar\./, reason);
    }
    const job = parseFailureReason(reason, { job: true });
    assert.equal(job.kind, 'cs2-running', reason);
    assert.equal(job.retryCanHelp, false, reason);
    assert.equal(job.message, JOB_CS2_RUNNING_MESSAGE, reason);
    assert.doesNotMatch(job.message, /Elimínala de Partidas|Reintenta|reintenta/, reason);
    assert.equal(jobFailureTitle(reason), FAILED_STRIP_LABEL.capture, reason);
  }
});

test('invalid picture capture explains overlays and offers retry on reels, not on failed jobs', () => {
  const reason = 'capture_picture_invalid: seg-002 (black picture (mean luma 16.0)); disable overlays or check CS2 video settings and retry';
  const reel = parseFailureReason(reason);
  assert.equal(reel.kind, 'capture-picture-invalid');
  assert.equal(reel.retryCanHelp, true);
  assert.match(reel.message, /negro o congelada/);
  assert.doesNotMatch(reel.message, /seg-002|\u2014|\u2013/);

  const fullDemo = parseFailureReason(reason, { fullDemo: true, fullDemoPlannerVersion: 'full-demo-editorial-v1' });
  assert.equal(fullDemo.kind, 'capture-picture-invalid');
  assert.equal(fullDemo.retryCanHelp, true);

  const job = parseFailureReason(reason, { job: true });
  assert.equal(job.kind, 'capture-picture-invalid');
  assert.equal(job.retryCanHelp, false);
  assert.equal(job.message, JOB_CAPTURE_PICTURE_INVALID_MESSAGE);
  assert.equal(jobFailureTitle(reason), FAILED_STRIP_LABEL.capture);
});
