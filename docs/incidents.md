# Incident notes

Domain rules and the incidents they come from: what the user saw, the cause, the fix and the measurements.

## Full Demo audio mastering (`internal/editor/full_demo_audio*.go`)

### Incident: loudnorm target driven out of range (Studio 3.0.0, 2026-09-10)

A 14-minute 1080p60 Full POV render failed twice at 81 % with:

```
[Parsed_loudnorm_0] Value -10.180000 for parameter 'TP' out of range [-9 - 0]
Error applying option 'TP' to filter 'loudnorm': Result too large
```

The native AAC master loop (now `masterFullDemoMeasuredProgram`) re-targeted
`TargetTPDBTP` downward by the decoded true-peak overshoot on every attempt
without any bound. Large overshoots pushed the third attempt below loudnorm's
accepted range, ffmpeg refused the filter, and the render aborted before ever
reaching the Media Foundation AAC recovery that exists precisely for this case.
The same user had already hit the un-recovered variant in 2.4.62
(`audio_loudness_failed ... after three masters`), so the recovery path was
built, but the retargeting loop could still bypass it. Fixed in `aa079cdb`.

Rules that follow from it:

- **Every value fed into an ffmpeg filter must be clamped to the filter's
  documented range** before building the command. Known ranges:
  `loudnorm` `I` in `[-70, -5]`, `TP` in `[-9, 0]`, `LRA` in `[1, 50]`.
  Use `nextMasterTarget` for master retargeting; do not mutate
  `attemptTarget` inline.
- **Feedback loops that adjust a parameter from a measurement need a bound
  and an exit condition.** If the clamped next target equals the current one,
  stop retrying and hand over to the next strategy (the AAC recovery chain,
  `runFullDemoAACRecovery` then `finishFullDemoAACRecovery`)
  instead of repeating a target that already failed.
- **Do not add a new fallback stage without proving the earlier stages can
  reach it.** Write a unit test that drives the loop with the measured values
  from the incident (see `TestFullDemoMasterRetargetStaysWithinLoudnormRange`)
  and asserts the hand-over happens.
  `loudnessFilter` and `ProgramAACFallbackMaster.filter` clamp where the
  argument is built, and the initial targets come from `aacHeadroomTarget`
  and `initialAACRecoveryMaster`.
  `TestFullDemoFilterBuildersClampOutOfRangeTargets` and
  `TestFullDemoRetargetStaysInRangeAndExhaustsForAnyMeasurement` guard both;
  add any new computed filter option to `computedFilterRanges`.
- A retarget must also make progress. `nextNativeMaster` hands over to
  recovery as soon as a native master lands no closer to the acceptance window
  (`fullDemoAACMissDB`) than the one before it. loudnorm only runs `linear`
  when the measured LRA fits the target and `measured_TP + gain` stays under
  the TP target; otherwise every pass logs `normalization_type: dynamic`, and
  a lower TP target just tightens its limiter. Job b7c0c77e (2026-09-26, input
  -32.59 LUFS / LRA 19.2) went -15.6 -> -20.5 -> -25.4 LUFS over three native
  masters before recovery delivered -14.4. Before tuning the retarget, check
  `normalization_type` of the master pass itself (the `measured_*:linear=true`
  filter; `program-master-N.txt` is only kept when FFmpeg fails, so rerun that
  filter to `-f null`). The measurement logs (`decoded-aac-*.txt`,
  `program-*-input.txt`) always say `dynamic` because they run without
  `measured_*`. `TestFullDemoNativeMasterHandsOverWhenRetargetDiverges` pins it.
- AAC recovery moves the limiter with the gain. Its first master limits at
  `TargetTPDBTP - 3.5`; on a program whose loud parts carry the integrated
  loudness, that limiter, not the gain, sets the level. Adding `x` dB to both
  the gain and the ceiling scales the candidate by exactly `x` dB, so
  `ProgramAACFallbackMaster.corrected` moves both by the whole shortfall, up or
  down, when the decoded peak leaves room. Without room the ceiling stops at
  `aacHeadroomTarget` and the gain still takes the whole shortfall, up to
  `aacRecoveryMaxGainDB`. A program of short, isolated hits can still exhaust
  the three attempts there, because the limiter takes the extra gain back.
  Three attempts are too few for small steps. Studio 5.28.0 (2026-11-26) held a
  14:45 Full Demo at -18.45, -18.38 and -18.19 LUFS because only the gain moved.
  With gain steps of 1.5 dB, Studio 5.48.0 (2026-12-26) ended at -14.54 LUFS,
  0.04 dB outside the window, and Studio 5.46.0 (2026-12-26) went -11.50,
  -12.01, -12.63 on a program that dynamic loudnorm had left too loud.
  `TestFullDemoAACRecoveryScalesACandidateThatFitsStraightToTheTarget`,
  `TestFullDemoAACRecoveryLiftsALimiterThatHoldsAQuietProgramDown` and
  `TestFullDemoAACRecoveryConvergesOnLoudBurstsAndSharpPeaks` pin it.
- Media Foundation (`aac_mf`) is a Windows OS component, not something the
  installer can bundle. Stripped builds such as Atlas OS and "N/KN" editions
  lack it, so recovery falls back to FFmpeg's native `aac`. Do not bundle it.
  `ffmpeg -encoders` lists `aac_mf` there too: only a trial encode
  (`aacRecoveryProbe`) proves it opens, and a failed real encode also falls back.
- A team voice track with no gated loudness (`input_i` `-inf`) is silent and
  mixes at unity gain, whatever its peak. Studio 5.44.1 (2026-12-16) failed a
  14:53 Full Demo four times with `audio_loudness_failed: non-finite input_i`
  on a voice track that peaked at -51.05 dBTP, above the -60 dBTP residue
  bound that the program and decoded-AAC parser keeps (`silentPeakDBTP`).
  Only `parseVoiceLoudnessMeasurement` drops the bound.
  `TestFullDemoVoicePrepAcceptsAnUngatedTeamTrackWithAnAudibleClick` and
  `TestFullDemoVoiceLoudnessWithoutGatedLoudnessIsSilent` pin it. A voice track
  so quiet that loudnorm cannot reach the target (`target_offset` `inf`; a pro
  demo of 2026-12-23 measured -66.75 LUFS) is silent too.

### How to diagnose a user's render failure

- The UI shows a generic message ("No se pudo completar el video en este
  equipo"). The real ffmpeg stderr is kept in remote telemetry.
- Query it with `bash scripts/telemetry-query.sh incident CH-XXXX-...`
  (needs `~/.config/cliphub/telemetry-agent.env`). `stats 24` gives
  fingerprints without messages. Look at `pipeline.error` events with
  `class=render:variant` and read `message`.
- Map the UI percentage to the pipeline stage using the weights in
  `internal/editor/short_pack.go` (`renderShort`) and
  `internal/editor/progress.go`; 76-82 % is the loudness/AAC master loop,
  83-86 % is AAC recovery, 87 %+ is delivery verification.
- Working-directory logs (`out/logs/program-*.txt`) are deleted with the
  stage directory, also when `ZV_MEDIA_WORK_DIR` is set. Read the stderr
  from telemetry instead.

### Incident: a slow PC's Full Demo render was cut at the fixed deadline (2026-11-16)

A Full Demo of 18 rounds (23 min of video) failed at exactly 20 minutes with
`zv-editor.exe: exit status 1: context deadline exceeded`, outcome `timeout`.
Every FFmpeg step had finished; that PC renders at about 2.5 times the video
length, and the worker gave every render the fixed `ZV_RENDER_TIMEOUT`.

- Scaled render deadline (`internal/workers/render_timeout.go`): a
  `RenderWorker` render gets a multiple of its program length plus setup time,
  never less than the configured deadline. The program is a Full Demo's approved
  timeline, else the captured plays (`playsLength`), since a summary has no
  length cap; a Short's plays are short enough that the default deadline already
  covers them. Stream clip and timeline renders keep the configured deadline. It
  mirrors the capture deadline in `internal/workers/capture_timeout.go`.
- An editor run that its deadline cut fails with `render_timeout:`, which
  Studio explains in Spanish (`web/lib/api/failure-reason.ts`) instead of the
  generic message.
- The inline queue puts no attempt timeout on render tasks, so the worker's
  deadline is the only cap.
- Tests: `internal/workers/render_timeout_test.go`.

### Capture tail shortfall tolerance (2026-09-22)

A 64 Hz round window can map to a fractional frame count (2040 ticks =
1912.5 frames); `TickFrames` rounds up and HLAE may deliver one frame less.
`recording.FullDemoTailPadToleranceFrames` (2) accepts that shortfall, the
item stream clones the last frame with `tpad` before `trim`, and the pads are
recorded as `capture_tail_pads` in the render evidence and
`full-demo-delivery.json`. Anything larger still fails with the original
coverage error.

- Do not raise the tolerance to hide real capture loss; a larger gap means
  HLAE dropped frames, not rounding.
- Audio needs no pad: every bus is already `apad`/`atrim`-ed to the canonical
  sample count.
- Bumpers get the same pad (issue #322, 2026-10-29). A bumper's planned length
  rounds its container duration, which the audio track or a late video start
  sets, so an uploaded clip can hold one frame less than planned. A 7.000 s
  intro with 419 frames from 0.016 s and a sponsor with 1182 of 1183 failed a
  whole Full Demo delivery by 2 frames.
- Before any item encodes, the render decodes each bumper at 60 fps. A
  shortfall up to the tolerance becomes the exact pad, kept in
  `bumper_pads` of the render evidence; a larger one fails at once with
  `full_demo_asset_invalid` and names the clip to re-export.

### Incident: rounds lost their first frames when HLAE started recording (Studio 5.46.0, 2026-12-23)

On CS2 1.42.0.2 a two-round Full Demo failed with `full_demo_capture_incomplete`
in 8 of 10 captures, 3 or 4 frames short, with HLAE 2.193.2 and 2.194.0 and with
the recorder of 5.46.0. The clips kept the same offset from their first frames on: the loss was
at the start of the take. Before `mirv_streams record start` CS2 runs on the wall
clock, so the slow frame that opens the take advances the demo 4 or 5 ticks. A
traced failure asked for tick 10594, started at 10596 and drew its next frame at
10600.

- The schedule sets `host_framerate` to the capture rate half a second before each
  window and frees it with the record end (`internal/recording/capture_cadence.go`,
  `TestCaptureHoldsTheFrameRateFromBeforeEachRecordStart`), so a slow frame costs
  time and not demo ticks. Windows closer than that share one lock. The tolerance
  above stays at 2.

## Full Demo overlay format (`internal/demooverlay`, `recapplan.Options`)

### Incident: FACEIT demo rendered with demo-facts-only overlays (Studio 3.0.1, 2026-09-10)

The first Full Demo render with a custom HUD (Circuit) came out with the
legacy intro/outro layout instead of the FACEIT one. The HUD was not the
cause: the editorial plan flow (`f2b74939`) had replaced the always-on
`demoSource: faceit` of the old Studio chain with a plan field
`overlays.source` that defaults to `"demo"`, and that field was the only
input to the overlay layout. `source_kind` ("Origen de la demo") was
validated but never read. Every render between the two flows had failed for
unrelated reasons, so the format change surfaced days later on the first
successful render and was blamed on the newest feature.

Rules that follow from it:

- `recapplan.Options.OverlaySource()` is the single resolver: the demo origin
  (`source_kind`) owns the intro/outro layout; `overlays.source` only adds
  FACEIT enrichment to a plain demo. `web/lib/full-demo-plan.ts`
  `fullDemoOverlaySource` mirrors it and both are covered by tests.
- Do not add a plan option that the render never reads. If a field exists in
  the wire and the UI, something must consume it or it must be removed.
  `TestEveryChangeableFullDemoOptionIsRead` enforces it with type-checked
  reads for every field the execution gate lets a user change; reads in
  `internal/httpapi` and `cmd/zv` do not count, because they never reach the
  video.
- When a user reports a regression "caused by feature X", check telemetry
  for the last successful run of the same path before X shipped. If every
  run in between failed, the regression window is the whole gap, not X.

### Outro scoreboard timing (2026-09-25)

The outro scoreboard starts no earlier than
`recapplan.ScoreboardAfterLastKillSeconds` after the last kill and ends with
the gameplay span (`generatedFullDemoOverlayEffects`). With the scoreboard
enabled, the planner extends the final round's tail to fit that second plus
`recapplan.ScoreboardSeconds` (`EndReason` `scoreboard-tail`), capped three
seconds before the demo end because Full Demo windows are exact. It extends only a surviving POV and only when safe tail trim is
approved, so an uncertified post-match tail is trimmed instead of failing the
capture. Toggling the scoreboard therefore changes the final capture window.
Real demos can stop about 6.5 s after the match-ending kill (19-round FACEIT
Mirage, 2026-09-25), so the scoreboard there lasts about 3.5 s; the video is
not padded with frozen frames to reach the full 8 s.
The cap was two seconds until a GOTV demo (HyperX Retake, Nuke, 2026-11-01)
ended playback 2.16 s before its last tick and the final round came up 9
frames short (`full_demo_capture_incomplete`). Do not lower it again.
The same three seconds cap the final round's normal round or death tail, so a
final round without the scoreboard extension also stops before GOTV playback
does. The cap never ends the window before the round end or the POV death.
A Full Demo of one round (`options.rounds` with one number: `record_round_pov`,
the Replay's round POV, `plan_full_demo rounds`) has no final scoreboard
(2026-11-28). With it, round POVs showed the Match results table over their
last 8 s of live play, once over the POV's own death: the scoreboard is drawn
over the last round's gameplay, and a dead POV's window ends 3 s after the
death, so there is no free tail to put it on. `recapplan.CanonicalNewOptions`
keeps `overlays.scoreboard` only for two rounds or more, the round keeps its own
round or death tail, and the execution gate refuses a one-round plan approved
with the scoreboard. Test:
`TestAOneRoundVideoEndsWithTheRoundWithoutTheFinalScoreboard`.

## HLAE pin and CS2 updates (`desktop/src/hlae-tool.*`)

### Incident: every capture failed after a CS2 update (Studio 4.0.1, 2026-09-23)

A user reported "Full Demo renders stopped working after the last updates".
Telemetry showed the render never ran: `record:demo` exited 6 after 5 s with
`HLAE hook crashed with a native error dialog ("Error - AfxHookSource2")`.
Nothing in the capture path had changed since the last good run (3.0.8); the
CS2 update of 2026-09-22 (build 14182) broke AfxHookSource2's signature scan in
every HLAE release, including 2.192.2. Studio 5.0.0 pins
`2.192.2-cliphub.1`: the official 2.192.2 archive with `x64/AfxHookSource2.dll`
rebuilt from advancedfx PR #1213 (provenance in `cliphub-build.txt` inside the
zip). `assemble.mjs` stages the pinned archive from `desktop/.hlae-cache/` when
its sha256 matches the pin and only downloads `url` otherwise, so a local
package does not depend on the archive being published.

Rules that follow from it:

- Exit code 6 / `capture_incompatible` means HLAE vs CS2 build, not a ClipHub
  regression. Check the advancedfx issues and releases and the CS2 update time
  against the user's last successful capture before bisecting our commits.
- Studio passes `ZV_HLAE_PATH` for the HLAE it provisioned and reinstalls it
  when its cache digest does not match, so users cannot work around a broken
  HLAE by installing one themselves. Since Studio 5.4.3 that HLAE is the
  latest official release (see the 5.4.1 incident below); the pin is only the
  bundled fallback.
- When advancedfx has no fixed release yet: build `AfxHookSource2` from the
  fix (`cmake --preset x64-release`, then
  `cmake --build build/x64-release --config Release --target AfxHookSource2`),
  replace only `x64/AfxHookSource2.dll` in the latest official zip, and pin the
  result. `treeSha256` is the digest `runtime-tools.ts` computes over the
  `Expand-Archive` output (path, NUL, file sha256, newline per file in
  `localeCompare` order); recompute it, do not reuse the zip sha256.
- Prove the pin with a real capture on the current CS2 build before release:
  reproduce the crash with the old pin, then capture a kills plan, a
  `deathnotices` plan and a Full Demo subset with the new one.
- Go back to an official advancedfx release as soon as one supports the
  current CS2 build.
- Building advancedfx with only VS Build Tools needs `-products *` in the
  `vswhere` calls of its top-level `CMakeLists.txt`, and the shader step fails
  with code 9009 when `NoDefaultCurrentDirectoryInExePath` is set in the
  environment.

### Incident: black first-person capture with the interim pin (Studio 5.0.0, 2026-09-23)

A user's Full Demo render passed every check but the video was black while
the POV player was alive: only the native HUD and crosshair were drawn, and
the world appeared only on the death camera. The delivered 1080p60 file
averaged 2.4 Mb/s, against about 40 Mb/s for a normal capture. The
`2.192.2-cliphub.1` DLL had been built from `8f355239`, an intermediate
commit of PR #1213. Upstream then landed `9ba34af6` ("Fix
QueueCallbackBeforeUi being called in random order from different threads
and in wrong state") and shipped both in official 2.192.3 the same day.
The failure depended on the machine: the pin's own 17-round Full Demo run
on the dev PC captured normally. Studio 5.1.1 pins official 2.192.3.

- Build an interim DLL only from a merged upstream commit, and re-pin the
  official release as soon as it ships, even when the interim build looks
  fine locally.
- Delivery decode proves the file decodes, not that it shows the game. When
  verifying a capture, check its frames and bitrate (`blackdetect`,
  `signalstats`), not only exit codes.

### Incident: DeathMsg.cpp crash after the next CS2 update (Studio 5.3.0, 2026-09-24)

One day after 2.192.3 shipped, CS2 1.41.8.3 (build 25492732) made
AfxHookSource2 stop at a native `Error - AfxHookSource2` dialog reading
`Problem in ...\AfxHookSource2\DeathMsg.cpp:1248` while CS2 was still on the
Valve splash. advancedfx tracked it as issue #1216 and fixed it in official
2.192.4 (AfxHookSource2 0.41.4) the same day. Studio 5.3.1 pins 2.192.4.

- CS2 can break the pin twice in two days. Before bisecting a capture
  failure, compare `PatchVersion` in `game\csgo\steam.inf` with the CS2
  version named in the pinned release's AfxHookSource2 changelog.
- The installed tool folder is not a clean source for `treeSha256`: HLAE
  writes `ffmpeg/ffmpeg.ini` at runtime. Compute the digest over a fresh
  `Expand-Archive` of the release zip.

### Incident: a release shipped on a pin CS2 had already broken (Studio 5.4.1, 2026-09-28)

CS2 1.41.8.5 (2026-09-25) broke 2.192.4 again (`record:demo` exit 6,
`Error - AfxHookSource2`). advancedfx fixed it in 2.192.5 the next day, but
Studio 5.4.0 and 5.4.1 still shipped 2.192.4, and the first real render
after 5.4.1 failed. Studio 5.4.2 pins official 2.192.6.

Studio now always runs the latest official HLAE:

- At boot, `provisionHLAE` (`desktop/src/runtime-tools.ts`) asks for
  advancedfx's `releases/latest` (`hlae-latest.ts`) and waits only a short
  budget for the answer. When it is newer than the bundled pin, Studio
  downloads its `hlae_X_Y_Z.zip`. The archive must match the sha256 GitHub
  publishes for that asset (`digest`), and the extracted tree digest is
  recorded in the install marker and checked on every later boot.
  advancedfx signs releases with different PGP keys, so the GitHub digest
  over HTTPS is the trust anchor, not a pinned key.
- When the lookup does not answer within that budget, Studio starts with
  the newest install whose files still match its marker, or the bundled pin
  when there is none, and the lookup continues in the background. A newer
  verified release it finds is installed for the next boot. The background
  install only writes its own new version folder: it never touches or
  removes the version in use, and it stops when the boot attempt is
  cancelled, a retry starts or Studio quits. A PC whose lookup is always
  slower than the budget still gets new HLAE versions on a later boot.
- Offline, or when the lookup fails, Studio reuses the newest verified
  install; if the download or its verification fails, it falls back to the
  bundled pin. A failed lookup never blocks capture.
- `ffmpeg/ffmpeg.ini`, which zv-recorder writes into the HLAE folder on
  every capture, is excluded from the tree digest, so a capture no longer
  forces a reinstall on the next boot.
- `desktop-release.yml` runs `desktop/scripts/check-hlae-latest.mjs` in the
  rehearsal and compares the pin again before it publishes. Both fail unless
  `hlae-tool.json` is advancedfx's latest release.
  Bump the pin (and prove it with a real capture) before tagging.
- If CS2 updates while Studio is open, restarting Studio picks up a fixed
  HLAE, including one the background lookup installed during the previous
  run. The lookup starts only at boot.

### Known issue: picture frozen after a round end (HLAE 2.192.7, 2026-10-09)

A real capture with official 2.192.7 (AfxHookSource2 0.41.7) on CS2
1.41.9.0 (build 25815307) loaded the hook and recorded every planned frame.
In the one segment captured (a round 1 ace), the picture froze about one
second after the round-ending kill while the audio kept playing. It matches
advancedfx issue #1236, fixed on their `main` (`ebbcd883`) and not in any
release yet. Studio installs 2.192.7 at boot, so the pin does not change
what users run.

- A release bundled with 2.192.7 ships this defect. After the next
  advancedfx release, bump the pin and capture a segment that crosses a
  round end.
- `zv record` reported `capture_verified: true` and the canary issued its
  certificate: frame counts cannot see a frozen picture. The check in the
  next section now reports it, so the canary refuses a certificate for
  2.192.7 on this CS2 build.
- Fixed in official 2.192.8 (AfxHookSource2 0.41.8). Studio 5.5.1 pins
  2.192.10; four Short captures on CS2 1.41.9.2 with it reported no frozen
  picture.
- Studio 5.13.0 pins official 2.193.0; a one-round Short capture of a Nuke
  pro demo with it recorded the game picture (2026-11-07).
- CS2 1.42.0.0 (2026-11-19) broke 2.193.0 (`Error - AfxHookSource2`, exit 6).
  Studio 5.27.1 pins official 2.193.1 (AfxHookSource2 0.42.1); a five-play
  Short capture of a Cache FACEIT demo with it recorded the game picture
  (2026-11-20).
- CS2 1.42.0.1 (2026-11-24): Studio 5.31.0 pins official 2.193.2
  (AfxHookSource2 0.42.2); a one-play Short capture of a Vertigo Valve demo
  with it recorded the game picture (2026-11-24).
- CS2 1.42.0.2 (2026-12-23): Studio 5.47.0 pins official 2.194.0
  (AfxHookSource2 0.43.0); a seven-play Short capture of a Dust2 pro demo with
  it recorded the game picture and every play.

### Incident: frozen picture certified as a good capture (HLAE 2.192.7, 2026-10-09)

A canary with official HLAE 2.192.7 on CS2 1.41.9.0 (build 25815307) produced
`seg-001` with the planned 557 frames, but the last 60 repeated one picture
while the audio kept playing. The freeze began about 1 s after the
round-ending kill of round 1, with the round-win banner already on screen. In
the demo the POV was alive, turning and running over those ticks, so the game
moved and the capture did not (advancedfx issue #1236, fixed on main the same
day, not yet released). `zv record` reported `ok` with no warnings and
`certificate.mjs issue` certified it, because every check counted frames or
compared two timestamps.

`recording.FrozenPictureWarnings` now decodes each segment clip and reports any
picture repeated for `FrozenPictureMinSeconds` (0.25 s) or longer.
`zv record` adds the finding to `warnings`; `validate-real-result.go` fails on
it, so `certificate.mjs issue` refuses the certificate. The media oracle runs
the same measure on fake captures (`source:<id>:frozen-picture`).

- A frame repeats the one before it when no luma pixel changes by more than 8
  (`tblend` difference, then `blackframe=amount=100:threshold=9`). Do not
  replace this with `freezedetect` or any mean difference: a held angle
  changes a few hundred pixels per frame, which a mean cannot tell from
  encoder noise. `framemd5` cannot see a freeze at all: x264 keeps refining a
  still picture by 1 to 3 levels until the run ends, so every hash differs.
  Changes above the tolerance stop after about 10 frames.
- A keyframe re-encodes the still picture and exceeds the tolerance for one
  frame, so a single unmarked keyframe does not end a run (`last_keyframe` in
  the `blackframe` log). Without that, a 10 s freeze at the default 250 frame
  interval reads as three shorter runs. Do not join across any other unmarked
  frame: a tiny moving element makes marked and unmarked frames alternate.
- Calibration: 76 real segment clips captured before the bug (60 minutes at
  60 fps, three full matches plus kill segments) contain no run of 4 or more
  repeated frames. The incident clip has 49 (0.817 s from 8.467 s; the
  refinement hides the first 11). Tolerance 16 already yields legitimate runs
  of 7 frames and tolerance 32 runs of 31, so do not raise the tolerance.
- `recording.EvaluatePictureQuality` decides between failing and flagging. A
  clip that is mostly black or mostly frozen is invalid: the worker captures it
  once more and then fails with `capture_picture_invalid`. Any other black
  stretch of `BlackPictureMinSeconds` (1 s) or frozen stretch of 0.25 s only
  flags the video (#683): it is stored as `picture_defects` on the segment
  artifact, so a later partial capture keeps it, and reaches the render
  warnings, the video player and `list_videos`.
- A partial freeze only flags because a motionless POV with nothing animated in
  view could repeat frames legitimately, and that false positive would fail the
  same demo on every retry. Make it a failure only after measuring such a scene
  in a real capture.
- A black frame has a mean luma of 24 or less, HUD included. The 1 s minimum is
  a guess checked on synthetic clips only: measure real captures before
  lowering it.
- The check costs one decode per segment clip, four clips at a time: the 60
  minutes of 1080p60 above took 3 minutes. It is counted in `validation_ms`.
- To confirm a suspected freeze, read the POV's view angles for those ticks
  from the demo with demoinfocs: if they change while the picture does not,
  the capture is at fault.

### Incident: CS2 crashed in the playdemo rewind to tick 0 (Studio 5.5.1, 2026-10-29)

Every capture of one FACEIT Dust2 demo ended before round 1 with `CS2 exited
without the completed POV verification marker` (issues #318, #322). The CS2
console tail in telemetry shows the cause: CS2 logged `Demo Skipping: skipping
to demo tick 0 ... from full packet 1`, then `ResetBreakpadAppId` (the crash
handler), and never `Demo Skipping finished at tick 0`. A minidump showed
0xc0000005 in `engine2.dll`.

- Every CS2 demo opens with signon records without a tick, then a Packet and a
  FullPacket at demo tick 1, and playback always rewinds to tick 0. Healthy
  captures log the same skip line and then the finished line, so the layout
  alone does not predict the crash and no preflight can refuse the demo.
- The recorder already classified this crash as `unplayable_start`, but only
  when the HLAE script armed at tick 0. Here it armed at tick 1, so the worker
  treated it as transient and relaunched the same demo twice. The rewind lines
  now decide when CS2 logs them; a crash after `mirv_streams record start` or
  after the finished line stays a generic failure.
- A copy with those two ticks set to 0 captured all 24 rounds. After an
  `unplayable_start`, the worker and `zv short` relaunch once with
  `--tick0-demo-copy`: `internal/demostart` writes that copy to a temp folder
  for CS2 only. The plan, its SHA-256 and the stored demo stay the original,
  and the run performance records `tick_zero_demo_copy`. The copy attempt has
  its own budget, separate from the transient restarts.

### Incident: CS2 exited seconds after launch, before playdemo (Studio 5.22.0, 2026-11-14)

One user's captures failed 9 of 10 launches with `CS2 exited without the
completed POV verification marker`. The console tail stopped at
`ResetBreakpadAppId`, about 8 s after launch, and a relaunch of the same demo
captured fine. The tail cannot say why CS2 died, and the minidump stays on
the user's machine.

- The capture job now watches its own `cs2.exe` (`cmd/zv-recorder/cs2_exit_windows.go`).
  On a missing attestation, the `cs2 exit:` line and the failure reason carry
  the exit code, its lifetime and the Windows Application Error event for that
  PID: faulting module, version, exception and offset.
- Read it from `pipeline.error` in telemetry before you guess at the cause.
  A faulting module outside CS2 (GPU driver, overlay, antivirus) is the user's
  machine, not ClipHub.

### Incident: a capture hung for 40 minutes, and CS2 without Steam was relaunched (2026-11-16)

One user's Full Demo capture logged `cs2 build:` and then nothing until the
recorder's own deadline ended it with a bare `context deadline exceeded`.
`cs2.exe` was running but never started the demo, and the wait loop returned
the deadline without the console tail. The same user earlier had a CS2 that
quit about 20 s after launch with exit code 0x64; the console tail said
`SteamAPI_Init failed ... Steam is probably not running.` The worker treated
that as a transient crash and relaunched CS2 for nothing.

- Inactivity watchdog (`cmd/zv-recorder/capture_stall.go`): while the owned
  `cs2.exe` runs and the capture is not yet verified, the console log or a file
  under the capture output must change. After `captureStallLimit` without
  either, the wait ends with `capture_stalled:` and stops that `cs2.exe` the
  way the other failure paths do: only a process this run saw. It also ends a
  capture that froze after it started recording, so Studio's copy does not
  claim the demo never played. A verified capture belongs to the grace close,
  not the watchdog.
- A wait cut by the watchdog or by the recorder's deadline logs the console
  tail, the `cs2.exe` window titles and a `cs2 stall:` line, so telemetry shows
  where CS2 stopped. The console tail keeps the Steam text on purpose.
- The worker (`internal/workers/record_failure.go`) turns the Steamworks text
  into `steam_not_running:` and keeps `capture_stalled:` as the reason. Neither
  is relaunched: both repeat until the user fixes Steam or CS2. Studio shows a
  Spanish message for each (`web/lib/api/failure-reason.ts`), with its own
  job-level copy on the failed partida row, which has no retry button.
- Tests: `cmd/zv-recorder/capture_wait_test.go`, `internal/workers/record_failure_test.go`.

### Incident: CS2 stopped on a Steamworks "Launcher Error" dialog (2026-11-17)

A user's CS2 opened a native `Launcher Error` MessageBox (`FATAL ERROR: Failed to
initialize the Steamworks SDK. ConnectToGlobalUser failed.`) instead of the game.
Nothing reaches the console log, so only the 5-minute watchdog ended it.

- The recorder refuses to launch CS2 while `steam.exe` is not running, and the
  capture wait treats a `Launcher Error` window of `cs2.exe` like the HLAE hook
  dialog: it reads the dialog body (`winproc.DialogText`), stops that `cs2.exe`
  and fails at once (`cmd/zv-recorder/cs2_dialogs.go`).
- Both carry the `steam_not_running:` prefix when the text names Steam; another
  launcher error is `cs2_launcher_error:` with the dialog text for telemetry.
- `ConnectToGlobalUser failed` with Steam open usually means Steam is signed
  out or runs with other rights than CS2 (one of them as administrator), so
  the Studio copy says to restart Steam without administrator rights.
- Tests: `cmd/zv-recorder/capture_wait_test.go`, `internal/workers/record_failure_test.go`.

### Incident: HLAE and FFmpeg not installed when Studio started from PowerShell 7 (2026-11-17)

A Studio started from a PowerShell 7 session inherits PS7's `PSModulePath`. The first
boot extracts HLAE and FFmpeg with Windows PowerShell 5.1's `Expand-Archive`, which then
loaded PS7's `Microsoft.PowerShell.Archive`, failed with a non-terminating error and
exited 0 with an empty folder: "installation is missing required files", and neither tool
was installed. A Studio started from Explorer was not affected.

- `expandArchive` (`desktop/src/runtime-tools.ts`) starts `powershell.exe` without
  `PSModulePath` (`windowsPowerShellEnv`), so 5.1 rebuilds its own, and with
  `$ErrorActionPreference = 'Stop'`, so a failed extraction exits non-zero with its error.
- `scripts/local-studio.ps1` hashes through .NET for the same reason.
- Test: `desktop/src/runtime-tools.test.ts`.

## Full Demo render lab (`zv-editor lab`, 2026-09-26)

A full render takes 20+ minutes, so check a render change one stage at a
time first. The lab replays the inputs of a job's last render of a variant:

1. With Studio (or `zv serve`) running, `zv full-demo lab-bundle --job <uuid>`
   writes `<data>/lab/<job>-gameplay-pov-60/` with the localized clips, the
   Full Demo execution and `editor-args.json`. It copies the clips (about 5 GB
   for a full match), needs one earlier render of the variant, and never
   renders or writes render state. Studio keeps the clips of only the newest
   rendered Full Demos (Capturas guardadas in Almacenamiento, 0 keeps none), so
   start Studio with `ZV_KEEP_FULL_DEMO_CAPTURES=1` before that render to keep
   every one for the lab.
2. `zv-editor lab <mode> --bundle <dir>` runs one stage through the production
   code and writes `lab-evidence.json` under `<bundle>/lab-work/`:
   - `plan`: timeline items, overlay windows, transitions, clamped loudness
     targets. No FFmpeg.
   - `commands`: every FFmpeg argv of the program, built but not run; only
     the transition motion probe runs, as it does before a render.
   - `item --index N --seconds 8`: renders one item prefix with the
     production command and measures frames against expected, bitrate,
     `blackdetect`/`signalstats` luma and loudness, plus three PNG stills.
   - `audio`: program audio and the real master/AAC recovery loop over a
     black placeholder video; lists every master target and measurement.
   - `delivery --file <mp4>`: strict delivery check plus the same
     measurements on any delivered file.

Without a real job (cloud sessions, a fresh checkout),
`zv-editor lab synth --out <dir> [--rounds N] [--size WxH]` writes a
synthetic bundle in seconds. It plans a demo of N rounds (default 3) with
the current planner and default options (native HUD), generates one
test-pattern H.264/AAC capture per round with the exact `TickFrames` count,
a team-voice track and a ten-player roster overlay, and writes capture
evidence from `recording.FullDemoExpectedCaptureCvars`. `--plan` takes an
approved snapshot instead, if it has the native HUD, no media assets and no
FACEIT overlay (their data comes from the job).
Every mode then runs on it and marks its evidence `synthetic`.

- A synthetic bundle proves timing, commands, overlays and loudness
  mechanics, not how CS2 footage or real voice looks or sounds. Use a real
  bundle when the change depends on the footage.
- The mandatory intro and scoreboard overlays need Studio's Chromium renderer: `synth`
  records `ZV_OVERLAY_RENDERER_PATH` when it is set, and without a renderer
  every mode stops at "neon overlay requires the Studio Chromium renderer".
- `synth` writes the Full Demo editor arguments itself;
  `TestSyntheticLabBundleArgumentsMatchAFullDemoRender` fails when
  `RenderWorker.writeEditorInputs` changes them. Update both together.

- Use `item` and `audio` as the runtime evidence for a render change, and
  look at the stills: a decodable file is not proof the game is visible.
- A change the lab cannot reach (capture, HLAE, publication) still needs a
  real render.
- Nothing deletes `<data>/lab`, not even deleting the job; remove old
  bundles by hand.

## Editing a finished video (2026-11-18)

Mis vídeos edits a finished video without a new capture when the change only
touches the render, and keeps every version.

- `recapplan.Document.CaptureHash` is the capture identity: HUD type (native or
  custom), POV 1:1, pro settings, the rounds and the final scoreboard (it
  extends the last round) move it; HUD design, style, switches, names, portrait,
  brand kit, transitions, overlays, sound and clips never do. A new render-only
  option keeps it. Test: `TestCaptureIdentityByOption`.
- `recording.MissingFullDemoRounds` predicts the record worker's per-round
  reuse for `POST /full-demo/capture-check` and `GET /full-demo/plan`; the
  worker still verifies each clip's hash. Test:
  `TestFullDemoCaptureCheckSaysWhichRoundsAnEditMustRecord`.
- When a Full Demo render is ready, `captureretention.Apply` frees the clips
  of the rendered Full Demos outside the newest N (default 3, 0 keeps none),
  skipping busy jobs; `ZV_KEEP_FULL_DEMO_CAPTURES` wins. A failure is logged
  and never fails the render. Tests: `full_demo_retention_test.go`.
- Render revisions are versions: none is deleted on its own, and the current
  one cannot be deleted alone. Test: `TestEditingAVideoKeepsEveryVersion`.
- The producers say "Volver a montar" or "Volver a grabar y montar". A Full
  Demo asks the capture check; a Short predicts it in
  `web/lib/produce/edit-capture.ts` from what `recordingOutputsReady` compares
  (plays, HUD, framing, death reel, victim replay). Test: `edit-capture.test.ts`.
- The low space warning assumes 40 Mb/s of capture and 20 Mb/s of render and
  never blocks. Test: `TestSpaceCheckWarnsWhenTheEstimateDoesNotFit`.

## Render QA warnings are informational (2026-09-25)

Renders and compositions with QA warnings used to park in `review_required`
until a human pressed "Resolver revisión QA", which stalled every run an AI
agent drove end to end. The gate was removed: warnings are stored on the
render state and shown, but the render is `ready` / `composed`, publishable
and downloadable.

- Do not reintroduce a human sign-off step, a `review_required` status, or a
  warnings-based publish gate. If a warning signals a real defect, fail the
  render with a clear error instead.
- `RenderVariantStatusReview` and `job.StatusReviewRequired` remain only so
  old durable documents decode; stored review states are promoted to `ready`
  on read and by the startup materialization pass.

## Audio dropouts and clicks (`internal/recording/audio_defect_detect.go`, 2026-12-22)

A user reported digital clicks in long captures with many POV changes. The cause
is unknown; ClipHub has no WASAPI capture. The check reports where a fault is and
the first stage that has it: the take's HLAE `audio.wav`, the muxed segment or
the final video. It never holds a video back.

- Attribution goes by what each video uses: a capture fault names the videos whose
  parts include that second of the segment, and only those videos say that their
  capture already had faults. `audio_checked` on the artifact tells a clean capture
  from one nobody checked, so an older capture never puts the blame on the render.
  A clip that several takes share is compared once, with the
  take it was muxed from.
- A fault in the final video is dropped when the edit made it: a hold or rhythm gap,
  a click at a cut between parts or at the end of the file, a click the music track
  has itself, or a gap where the music, decoded with the loop and filter of the
  render, was audible just before and falls silent throughout.
- A dropout in only one stereo channel is not reported as a gap. Looking at each
  channel needs a new calibration on real captures, because panned game audio
  leaves one side quiet.
- A gap is 4 to 500 ms at least 14 dB under the audio before it, with audio of
  RMS 0.01 or more abruptly on both sides. A click is a residual of a 16th order
  linear prediction above 0.05 of full scale and 16 times the 5 ms around it.
- Calibration (2026-12-22): 6 HLAE WAVs and 176 muxed segments of real captures,
  about 23 minutes with gunfire, gave no finding. Gaps of 5 to 20 ms inserted
  into them were found in 89 to 100% of the WAVs and 82 to 93% after AAC; a
  one-sample jump of 0.4 in 100% of the WAVs and half of the AAC copies.
- A splice (samples dropped with no abrupt jump) is mostly not detected.
- In 55 finished renders the only findings were gaps in two compilations, one of
  them at every loop of its music track. The music check above came after that
  measurement and was tried on synthetic tracks only.
- A recalibration needs the same two measures: clean real captures and inserted
  faults. Do not lower a threshold on synthetic audio alone.

## Demo scan failures reach the user with their cause (2026-09-26)

A user reported that a `.dem` "was not read": the upload page only ever said
"No se pudo escanear esa demo. Prueba con otro archivo .dem.". Every cause
collapsed into that line: `waitForStatus` threw a bare `job <id> failed`, the
roster scan's reason (`scan roster: parsing demo: demo_incompatible: ...`) got
no `failure_code` because `obs.ClassOf` only matched the marker as a prefix,
and CS:GO (`HL2DEMO`) demos were admitted although demoinfocs v5 always
refuses them.

- Upload rejections carry a code (`csgo_demo`, `not_a_demo`,
  `unreadable_demo`); `parseToEnd` tags every non-cancel parser error
  `demo_incompatible:`; `waitForStatus` rethrows the job's
  `failure_reason`/`failure_code`. `web/lib/demo-parse-flow.ts`
  `demoScanError` maps each code to its own advice.
- A new admission or scan failure needs a code and a line in
  `SCAN_FAILURE_HINTS`, not another generic message.
- A `demo_incompatible` scan on a fresh CS2 demo usually means a CS2 update
  changed the demo format before the parser caught up. ClipHub uses its own
  parser; `.claude/rules/demo-parser.md` says how to change it.

### Incident: every demo played after the CS2 update failed its scan (Studio 5.21.1, 2026-11-13)

The CS2 update of 2026-11-11 added `fixed8` fields to `CCSPlayerController`.
demoinfocs v5.2.0 read them as varints, so the scan of a new demo failed with
`demo_incompatible: nextByte: insufficient buffer` or died out of memory.
Captures on the new build still worked, so HLAE was not the cause.

- demoinfocs v5.3.0 fixes it (upstream issue #763). Telemetry showed the
  split: every failing scan had `patch_version` 14197, every older one passed.
- To prove a parser bump, build `cmd/zv-demo-players` with main's `go.mod`
  (`go build -modfile`) and with the branch's, then scan a demo played after
  the update. A demo from before the update does not show the bug.

### Incident: a library demo stopped the orchestrator on every start (Studio 5.21.0, 2026-11-13)

The library scan resumes unfinished demos at start. One demo ran the parser out
of memory (`fatal error`, exit code 2), so every start scanned it again and
Studio closed again. A Go fatal error skips defers, so the scan cannot record
its own death.

- Each start writes runtime fatal errors and unhandled panics to
  `<data dir>/crashes/<boot id>.txt` (`debug.SetCrashOutput`). A forced kill,
  the normal Studio close, leaves the file empty.
- A scan stores its boot id in `library/<id>/scan-running`. A later start
  counts a crash only when that boot's file is not empty; at two the demo is
  failed as `demo_unreadable` and Analizar can scan it again. A suspected demo
  scans alone. Tests: `TestLibraryWorkerFailsADemoThatKeptCrashingTheScan`,
  `TestLibraryWorkerDoesNotBlameADemoForAClosedStudio`,
  `TestCrashLogTellsACrashedBootFromAKilledOne`.
- A crash from another worker during a scan also counts against the demo
  being scanned. To diagnose, read the non-empty files in `crashes/`.

### Incident: a demo with a reconnected player failed as damaged (Studio 5.24.0, 2026-11-16)

Two users could not turn a demo into a match or a Demo completa. Two causes
followed each other on the same demo.

- First cause: CS2 patch 14197 (the `fixed8` fields above). Studio 5.17.1 to
  5.21.1 failed every new demo with `nextByte: insufficient buffer`.
  demoinfocs v5.3.0 (#517, Studio 5.22.0) fixed it, but demos that had already
  failed stayed failed.
- Second cause, still in 5.24.0: after a reconnect, `Participants().All()`
  lists a player twice, either as two `*Player` with the same SteamID64 or as
  one pointer under two user IDs. Both entries took the same slot and the
  positions encoder refused the frame (`slot 1 appears twice in the frame at
  tick 59020`). The round economy also counted that player twice.
  `playersBySlot` (`internal/tactical/participants.go`) now keeps one entry
  per slot for frames and economy: on the T or CT team, then connected with
  an entity, with a pawn, alive, a non-zero position, the slot's previous
  EntityID, the highest EntityID, the highest UserID. A new controller that
  is not on a team yet never beats a stale one that still holds T or CT.
  `appendFrame` stays strict. Tests:
  `TestDuplicateParticipantsLeaveOneSamplePerSlot`,
  `TestEconomyCountsADuplicatedPlayerOnce`,
  `TestPlayersBySlotKeepsThePreviousEntityOnATie`.
- Both failures showed as "dañada": `tacticalFailureClass` only looked at
  typed errors, so a wrapped `demo_incompatible:` became `demo_unreadable`.
  It now keeps the `obs.ClassOf` class (`demo_incompatible`,
  `truncated_demo`, `pov_demo`) and files an error that wraps
  `tactical.ErrEncodePositions` as `tactical_internal`, a Studio bug with its
  own `DEMO_ERROR_LABEL`. Only a stored message, rebuilt for the retry after an
  upgrade, is matched by its `encode positions:` text. A new
  class goes into `internal/telemetry/types.go` and
  `desktop/src/telemetry-journal.ts` together
  (`TestDesktopJournalAllowlistsMatchTheCollector`). Test: `TestTacticalFailureClass`.
  The collector on the VPS today rejects a whole batch with an unknown class,
  so deploy this collector before the Studio release that sends
  `tactical_internal`. This collector files an unknown `pipeline.error` class as
  `unknown` and keeps the batch, so a later class needs no deploy order. Test:
  `TestValidateBatchFilesANewPipelineClassAsUnknown`.
- A failure every attempt repeats (`tacticalClassFinal`) ends the library and
  tactical task on its first attempt with `asynq.SkipRetry` instead of parsing
  the whole demo again. A failure that can clear (a missing file, the disk)
  leaves the demo `parsing` until its last attempt. A read error under the
  parser (`*fs.PathError`, a cancelled context) is one of those: `demosafe`
  keeps a panicked error on the chain and `tagParseError` does not tag it
  `demo_incompatible`. Tests:
  `TestLibraryWorkerEndsADeterministicFailureOnTheFirstAttempt`,
  `TestTacticalWorkerEndsAnIncompatibleDemoOnTheFirstAttempt`,
  `TestTacticalScanRetriesAReadErrorAndEndsAFormatError`.
- `demoinfocs.NewParser` reads its first buffer at once and panics on a read
  error, outside any recover, so Studio's inline queue re-raised it and the
  orchestrator stopped. Production code now builds every parser through
  `demosafe.NewParser`, which returns that panic as an error with the
  `*fs.PathError` still on the chain, so the scan stays retryable. An
  `io.EOF` or `io.ErrUnexpectedEOF` on that first read means the file is
  empty or cut: it comes back as `demosafe.ErrDemoTooShort`
  (`truncated_demo:`), which the parser, tactical and library workers end on
  the first attempt. `batch` checks the file errors before `ErrPanicked`, so
  a file it cannot read is not labelled `panic`. Tests:
  `TestNewParserReturnsAReadError`, `TestNewParserRefusesAnEmptyDemo`, the
  first-read and empty cases of
  `TestTacticalScanRetriesAReadErrorAndEndsAFormatError`, the empty demo in
  `TestLibraryWorkerEndsADeterministicFailureOnTheFirstAttempt` and
  `TestProcessScanRosterEndsUnreadableDemoOnFirstAttempt`, `TestClassify`,
  and the guard `TestDemoParsersOpenThroughDemosafe` (`cmd/zv`), which
  fails when a tracked non-test file other than
  `internal/demosafe/demosafe.go` calls `demoinfocs.NewParser` or
  `NewParserWithConfig`, qualified or dot-imported.
- After an upgrade, `ResumeLibraryScans` scans a failed demo once more when
  what reads it changed. `library/<id>/scan-failed-build` records
  `parser=<demoinfocs version>;build=<vcs revision>` of the Studio that last
  failed or retried the demo. `demo_incompatible` (or an older
  `demo_unreadable` whose message carries `demo_incompatible:`) retries only
  when the demoinfocs version changed; `tactical_internal` and
  `map_uncalibrated` retry when the build changed. A plain value from before
  the parser part counts as an older build. A binary without a VCS stamp
  records `build=devel`, so `scripts/build.ps1` asserts the stamp. A retry
  whose queued state or enqueue fails clears the record. Damaged, truncated
  and POV demos are never retried on their own. Limit: a panic in a Studio
  event handler is tagged `demo_incompatible` too, so after a Studio fix it
  waits for a new demoinfocs or for Analizar. Tests:
  `TestClaimLibraryRetryAfterUpgrade`,
  `TestClaimLibraryRetryAfterUpgradeKeysEachClassOnWhatReadsIt`,
  `TestResumeLibraryScansRetriesAnIncompatibleDemoOnce`,
  `TestResumeLibraryScansKeepsTheRetryOfARefusedFailedDemo`,
  `TestResumeLibraryScansKeepsTheRetryWhenQueueingTheDemoFails`.
- The `level=error` noise in the same reports was `wait_for_job` polling a
  render variant before its state existed. That 404 (`render variant not
  found`) now logs at info; a 404 for a missing job stays an error. Test:
  `TestHTTPTraceLogsRenderVariantNotReadyPollBelowErrorLevel`.
- The duplicate was rebuilt with synthetic players; the users' demo was not
  available, so which of the two shapes it had is unknown.

### Incident: a pro demo panicked the parser when a player started a plant (2026-11-19)

From 2026-11-13 the `prepare` stage of the daily pro demo run
(`cliphub-community prepare-hltv`) failed every morning on HLTV match 2400507
(K27 vs LUNTIKI, Dust2) with a nil pointer panic in demoinfocs. When a player
starts arming the bomb, demoinfocs found the pawn that owns the bomb, then
looked it up again through the controller's `m_hPawn` to read the bomb zone.
In round 11 that handle named no pawn. Upstream v5.3.0 and v6 both had it.

- ClipHub moved to its own parser, `demo-parser-rsn` v1.0.0
  (`.claude/rules/demo-parser.md`). The plant reads the planting pawn
  (`TestBombStartedArming_ControllerPawnMismatch`).
- An audit of the parser found about 130 places where a valid demo could
  panic. Most came from two causes, fixed at the root: unchecked type
  assertions in the `PropertyValue` getters, and properties a CS2 build can
  rename read without a check. Tests: `TestPropertyValueWithoutValueReadsZero`,
  `TestPlayerWithoutPawnReadsZero`, `TestBindNewPlayerPawn_ControllerNotKnownYet`,
  `TestHandleGameEvent_UnknownEventIDIsSkipped`.
- The demo now parses to the end, but it has 9 players from round 1 (5 T,
  4 CT): one team played a man down. The parser loses no one.

### Incident: the daily pro demo run logged unknown grenade models (2026-11-26)

The `prepare` stage printed `unknown grenade model` with models `0` and large
hashes on most PGL Major Singapore 2026 maps. The parser learns a grenade's
model from the weapon entities it has seen, so a projectile already in flight
in a demo's first snapshot came before its weapon, or before its model was set
(model `0`), and was thrown as an unknown type.

- `demo-parser-rsn` v1.0.2 types such a projectile by its class, and an
  incendiary by `m_bIsIncGrenade` (`TestBindGrenadeProjectiles_TypeFromModelOrClass`).
  Only a class that names no grenade still warns, as a `ParserWarn`.
- No analysis changed: `internal/tactical` already fell back to the class and
  skips throws before the first round.

### Incident: the Focus HUD lost its recorded keys after a parser upgrade (Studio 5.22.0, 2026-11-21)

The Focus HUD draws the keys a player presses from the demo's user commands.
CS2 sends a button change in `CMsgServerUserCmd.delta_data`. demoinfocs v5.2.0
did not declare that field, so `internal/customhud` read it from the message's
unknown fields. v5.3.0 (#517) declares it, and so does `demo-parser-rsn`, so the
unknown fields came back empty and every change was dropped: on a Valve demo
`Extract` gave a button mask on 2 of a player's 4,665 alive states, and the HUD
showed almost no keys. Nothing failed, because the unit tests wrote the delta
into the unknown fields themselves.

- The delta is read from the declared field (`decodeMovementCommand`), and the
  tests build each command from wire bytes, so they follow whatever the parser
  declares (`TestMovementCommandFullDeltaAndSourceClock`).
- HUD telemetry is cached per job under `customhud.TelemetryVersion`, which
  moved to `broadcast-hud-v8` so a job extracted while the keys were missing
  is extracted again on its next render. A video already rendered keeps its
  picture.

### Incident: subtitles locked because a repeated demo kept a lost library copy (Studio 5.26.0, 2026-11-19)

A FACEIT demo imported on 2026-11-14 lost its library copy (`library/<id>/demo.dem`),
probably when Studio's data folder moved, and its scan failed as `demo_unreadable`.
Importing the same demo again through Crear linked the new job to that entry by hash,
so the Subtítulos panel read the lost path and said the demo was no longer on the PC.

- A repeated demo now puts its file back under the library entry and queues the scan
  again (`restoreLibraryDemoFile`), from Crear, from a library import and from the
  Subtítulos panel of a job already linked (`TestRepeatedDemoRestoresALostLibraryFile`).

## Match dates (`library.MatchDate`, 2026-11-13)

### Incident: FACEIT demos dated by their import day (Studio 5.21.1, 2026-11-13)

Demos downloaded from FACEIT rooms and imported weeks later all took the import
day as `played_at`, which broke the date filters, the `stale` warning in
Preparar and the order of recent matches in scouting. The CS2 demo header has
no date, and an import without `played_at` fell back to the import time.

- A match takes, in order: the `played_at` the importer sent; the earliest
  spray the game coordinator signed in the demo (`CPlayerSprayDecal.m_rtGcTime`,
  `parser.TrackSprayClock`), the only wall clock a CS2 demo carries; for a demo
  named after a FACEIT room (`1-<uuid>`), the start FACEIT gives
  (`faceit.Client.MatchStartedAt`); the import time. A date after the import
  is ignored.
- Many demos have no signed spray, so the FACEIT start is not optional.
- A rescan, or the FACEIT pass at each start (`workers.ReconcileFaceitMatchDates`),
  replaces only a date still equal to the import time (`library.DatedByImport`),
  so a date set by hand stays. Tests: `TestLibraryMatchDateContract`,
  `TestReconcileFaceitMatchDatesDatesOnlyMatchesOnTheirImportTime`.
- The web import follows the same order: the browser scan (`cmd/zv-scan-wasm`)
  returns the spray date as `playedAt`, the upload sends it as `played_at`, and
  ClipMind falls back to the FACEIT start when `CLIPMIND_FACEIT_API_KEY` is set.
  Uploading a demo again dates a match still on its import time
  (`TestUploadLibraryAnalysisDatesAMatchAnEarlierUploadLeftOnItsImportDay`).

## Local test environment caveat

`TestFullDemoConcatsTwoFixtureRounds`,
`TestFullDemoOverlayCompositesOntoFixtureCapture` and the
`internal/demooverlay` `RenderPNGs` tests fail on machines with
FFmpeg 9.x because `-filter_complex_script` was removed. The shipped FFmpeg
is 8.1.2, where they pass. Treat those as pre-existing when running
`go test ./internal/editor/ ./internal/demooverlay/` locally with a newer
FFmpeg, and do not "fix" them by changing the shipped command unless the
bundled FFmpeg is upgraded.

## Measuring performance

Use `bin/chperf` (C, `sh tools/chperf/build.sh`) before claiming anything is
faster or slower: `chperf snapshot` for the current picture, `chperf run` and
`chperf compare` for before/after (`chperf bench` for Go benchmarks). It
reads the evidence ClipHub already writes (`obs/spans.jsonl`,
`render-result.json`, `recording-result.json`) and prints JSON. `chperf
captures` also flags raw takes whose bitrate matches the black-capture
incident above. `chperf --help` lists the commands, their units, and the stats conventions.
Do not start `procs` or `run` workloads while a capture is recording to see the load: sampling is cheap, but extra work you launch competes with HLAE/CS2 and can drop frames.
Do not present stage `wall_ms` values as additive or as CPU time.
Trust a delta only when `wall_cv_percent` is under 10 (`run_noisy` otherwise) and the delta is larger than the run-to-run spread.

## Releases

- The steps are in [Release](../.claude/rules/release.md#steps).
- The in-app updater (`desktop/src/app-update.ts`, scheduled by `APP_UPDATE_START_DELAY_MS`
  and `APP_UPDATE_INTERVAL_MS` in `main.ts`) downloads and verifies the new installer in the
  background and installs only when the user presses Actualizar. It waits while
  `zv-recorder.exe` or `zv-editor.exe` runs (`desktop/src/studio-jobs.ts`).
- On 2026-11-14 the landing still offered 5.19.0 while Studio was at 5.23.0, because the
  ClipMind and landing deploy after the release was skipped.

## Pro match series and veto backfill (G7, 2026-11-10)

The harvester reads the series format and the veto from each HLTV match page into the
sidecar, and `prepare-hltv` copies them into the analysis header. Analyses prepared
before that hold only the map list, which gives the format and the decider but not who
banned or picked. A one-time backfill reads the match pages again without downloading
any demo:

1. On the operator PC, write one sidecar per analysed match:
   `cliphub-community sidecars -analyses C:\Users\reche\cliphub-hltv\analyses -out C:\Users\reche\cliphub-hltv\series-sidecars`
2. Read the veto of each into its sidecar (a visible window, one page every 6 to 12 s;
   a Cloudflare check waits for the operator):
   `pnpm --dir tools/hltv-harvester start -- --veto-backfill C:\Users\reche\cliphub-hltv\series-sidecars --out C:\Users\reche\cliphub-hltv`
3. Copy `series-sidecars` to the server and, as the service user, merge them into the
   archived analyses, then rebuild the catalog:
   `cliphub-community series-backfill -analyses "$CLIPHUB_COMMUNITY_ANALYSES_DIR" -sidecars <copied folder>`
   `cliphub-community pro-matches`
   Run the same `series-backfill` on the operator PC's `analyses` folder so both copies match.

`series-backfill` only rewrites the header of an analysis whose sidecar adds a format or a
longer veto; the position data is unchanged. The rewrite changes the file's hash, so
Studio treats those maps as prepared again: the next import of an imported map swaps in
the new file and refreshes its series while the series is still marked as written by an
import. A new `cliphub-community` also adds the `series` column to an old catalog on
first open and clears the file stamps, so its first `pro-matches` run rereads every analysis.

## Player labels and grenade trails over the gameplay (`internal/worldoverlay`, C4, 2026-11-15)

`player_labels` and `grenade_trails` are drawn by `zv-editor`, not by CS2 or HLAE.

- CS2's own overhead names would need `cl_teamid_overhead_mode` and
  `cl_drawhud_force_teamid_overhead`, which the Full Demo capture evidence pins
  and `recording.CaptureInputFingerprint` hashes, so turning them on changes the
  certified capture. Grenade trajectory cvars work only on a listen server, not
  in demo playback. Keep the capture unchanged.
- The render worker reads the demo inside each captured play
  (`parser.ExtractWorldTrack`, `world-track.json`): the POV's eye and view
  angles, the other living players, CS2's `m_bSpottedByMask` and the POV's
  `player_hurt`, and the grenade projectiles. `worldoverlay.Script` projects
  them with CS2's camera (default FOV 90 on a 4:3 basis, so the focal length is
  height / 1.5) into one ASS script per segment clip, drawn before any scale,
  crop or zoom. Tests: `internal/worldoverlay`, `TestRunDrawsTheWorldOverlayOnEachPlayButNotTheReplay`.
- The demo has no line of sight. An enemy is labelled only while CS2 marks it
  spotted by the POV or right after the POV hits it, and every label is drawn on
  top of walls. Only the POV team's grenades get a trail.
- Labels hide while the POV is scoped, for a few ticks after a zoom change (CS2
  animates the FOV), and while the POV is dead. A victim replay part, a match
  recap and a Full Demo get no world overlay.
- A missing demo or a failed read renders the Short without the overlay and logs
  why; a track of another demo or tick rate fails the render.

### Incident: Shorts left out their radar, player labels and grenade trails (Studio 5.24.0, 2026-11-24)

The demo parser's `Close` closes the reader it was built on when that reader
has a `Close`. The Short radar and world track open the stored demo, extract,
then close it themselves and check the error, so every extraction ended in
`close <demo>: file already closed` and the Short rendered without the overlay,
with only a log line (`radar left out`). The first Full Demo with the ClipHub
radar failed on the same error.

- `demosafe.NewParser` hands the parser the demo without its `Close` and keeps
  `Seek`, so whoever opens a demo closes it
  (`TestParserLeavesTheDemoToWhoeverOpenedIt`).

## Short grade and closing card (`internal/editor`, 2026-11-21)

### Incident: a velocity Short came out neon, its end card hid the last kill and its HUD showed twice (Studio 5.28.0, 2026-11-21)

- `gradeFilters` wrote each `EffectGrade` as an `eq` with no `enable` window, so the velocity kill effect's grade (one per kill, about 0.44 s each) graded the whole video and the grades compounded: 8 kills were about 3.8x saturation. A grade with a window now runs only inside it (`TestVelocityGradesOnlyAroundEachKill`); a grade with no window or a whole-Short one, like a preset's `on_segment` grade, keeps the ungated `eq`.
- The closing card (`end_card` or `stats_card`) never shrinks below `statsCardMinSeconds`, so a kill closer to the end than that was drawn over. `withEndCardHold` now freezes the last frame of a compiled Short, with silence, until the card fits after the last kill and its badge (`TestEndCardHoldsTheLastFrameInsteadOfCoveringTheLastKill`). The per-segment path, which has no parts, is unchanged.
- With `vertical_hud`, `CompilationFilter` left `VerticalHUDASS` on each part, so every part burned the HUD in on its own clock (the first play's score and time) and the post-concat zoom of a transition or kill effect scaled that stale copy above the real board. The HUD, like the centered kill feed and the subtitles, is drawn once after the concat (`TestVerticalHUDIsDrawnOnceAfterTheConcat`).

## Studio opened during its own update (`desktop/src/update-install-guard.ts`, 2026-11-25)

### Incident: "ClipHub Studio no pudo arrancar", `Cannot find module '../../server/lib/lru-cache'` right after updating to 5.33.1 (2026-11-25)

- The silent NSIS update shows no window while it replaces the install, so Studio looked closed. A launch from the shortcut (no `--updated`, parent `explorer.exe`) started at 20:45:24 while the installer still wrote `resources\web` until 20:45:27; the web server loaded a half-copied `next` and exited with code 1. The installer's own relaunch then hit the single-instance lock and only raised the broken window.
- The incoming installer now holds `<install folder>.update-installing.lock`, a file beside the install folder (visible to every user of a shared install, outside the profile and outside what an uninstall removes), opened exclusively with delete-on-close. The outer instance takes it in `customCheckAppRunning`, before the old version is removed; an elevated inner instance, which skips that check, takes it in `customUnInstallCheck`, before the new files are extracted. A failed open clears a read-only leftover and retries once; when the folder beside the install cannot be written, `customUnInstallCheck` falls back to `update-installing.lock` inside the install folder, which the installer can always write, and Studio checks both. Only if neither opens does the install go on unprotected rather than stop with the old version already removed. `customInstall` closes it after the files are in place, before it starts Studio, and Windows deletes it if the installer dies. The uninstaller takes no lock. A packaged launch that finds the lock held (`EBUSY`) exits before taking the single-instance lock; a missing lock, a leftover nobody holds or any other error starts Studio (`update-install-guard.test.ts`). Because the installer owns the lock, this also covers updating from versions without the guard.

## Workers die with the orchestrator (`internal/workers/worker_job_windows.go`, 2026-11-30)

### Incident: "Reiniciar" did nothing after Studio restarted during two Full Demo renders (Studio 5.36, 2026-11-30)

- The previous Studio process ended without its shutdown path while two Full Demo renders ran. Their `zv-editor.exe` trees (with FFmpeg) kept running with no parent. Startup reconciliation marked those renders interrupted, and one was requested again, so the same job rendered twice.
- The updater refuses to install while `tasklist` lists `zv-editor.exe` or `zv-recorder.exe` (`desktop/src/studio-jobs.ts`). The header said "Sin trabajos activos", so the button was enabled, and every click only wrote `[update] waiting: a capture or render is running` to `studio.log`.
- Every command a worker starts through `execCommandRunner` now joins one kill-on-close job object that the orchestrator holds for its whole life, so Windows ends the tool and everything it started when the orchestrator dies for any reason (`TestAWorkerTreeEndsWhenTheOrchestratorDies`). Only worker tools join it: a `steam://` launch or an Explorer window must outlive Studio.
- A tool starts suspended and runs only after it joins the job, so nothing it starts in its first instants escapes (`TestAWorkerRunsNothingBeforeItJoinsTheJob`). When the job cannot be created or joined, the tool still runs, and the orchestrator records a `worker_job_unavailable` error and reports the risk in `/api/capabilities` `workers.orphan_risk` and `studio_status` `orphan_risk` (`TestAWorkerThatCannotJoinTheJobRunsAndReportsTheOrphanRisk`).
- A boot "Reintentar" that cannot stop the previous attempt's processes shows the error screen with their names and PIDs and the next step, and sends `desktop.boot_retry_blocked` (`desktop/src/boot-retry.test.ts`).
- A click that the running-jobs check refuses now shows the error state with the reason, and "Reintentar" brings the button back to "Reiniciar" (`Reiniciar waits while a capture or a render runs` in `desktop/src/app-update.test.ts`).
- The orchestrator and the web server die with Electron too (#678). The orchestrator creates a kill-on-close job, hands its only handle to Studio (`ZV_JOB_HOLDER_PID`), and puts itself and the web server (`ZV_JOB_MEMBER_PIDS`) in it, so a hard crash of Electron or a failed `taskkill` at quit cannot leave an orphan that holds the data-directory lease (`TestTheOrchestratorAndTheWebServerEndWhenStudioDies`). The job allows silent breakaway, so what the orchestrator launches for the user still outlives Studio. When a boot fails while an orphan `zv-orchestrator.exe` from the same install runs without its Studio, the error screen offers "Cerrar el proceso anterior y reintentar" (`desktop/src/orphan-orchestrators.ts`).
