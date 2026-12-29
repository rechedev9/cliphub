---
paths:
  - "cmd/zv-recorder/**"
  - "internal/recording/**"
  - "internal/demostart/**"
  - "internal/cinematic/**"
  - "internal/cinematiccapture/**"
  - "desktop/src/hlae-*"
  - "desktop/src/runtime-tools.ts"
  - "desktop/scripts/check-hlae-latest.mjs"
---

# HLAE pin and capture

Capture runs CS2 through HLAE (`zv-recorder`). The history is in `docs/incidents.md`, section **HLAE pin and CS2 updates**. Read the incident named below before you change the code it covers.

## Pin and CS2 updates

- The pin is `desktop/src/hlae-tool.json`. At boot, `provisionHLAE` (`desktop/src/runtime-tools.ts`) waits a short budget for advancedfx's latest release and uses it when it is newer than the pin and its digest check passes. When the lookup does not answer in that budget, it starts with the newest verified install or the pin and finishes the lookup and install in the background for the next boot; the background install never touches or removes the version in use and stops when the boot attempt is cancelled or Studio quits. A failed lookup reuses the newest verified install, and a failed download or digest check falls back to the pin. A CS2 update while Studio is open needs a Studio restart.
- A release is refused unless the pin is advancedfx's latest release: `.github/workflows/desktop-release.yml` runs `node --no-warnings desktop/scripts/check-hlae-latest.mjs` in the rehearsal and compares the pin again when the tag publishes. Bump the pin and prove it with a real capture before tagging. [Release](release.md).
- Exit code 6 / `capture_incompatible` means HLAE against the CS2 build, not a ClipHub regression. Compare `PatchVersion` in `game\csgo\steam.inf` with the AfxHookSource2 changelog of the pinned release before you bisect ClipHub commits.

## Short capture rate

The selected capture rate belongs to the recording identity. A change between 60 and 120 FPS requires new footage, while a change in the edit alone can reuse compatible footage (TestCaptureNeededAnswersAsTheRecordTaskWould in internal/workers). Velocity ramps keep the timeline length (TestVelocityFramesAndImpactSamples in internal/editor).

## Cinematic pasadas

A Cinemática records the same ticks twice: `pov` and `external` (`cinematic.Pasadas`). `zv-recorder --pasada` takes the file `zv-parser cinematic` writes.

- The external pasada moves the camera through HLAE's `cViewRenderSetupView` in chase mode, because in-eye mode hides the player's body. Its script fails the capture when the hook never applied or the observer left chase mode (`internal/recording/external_camera_test.go`).
- The camera path is resolved before CS2 opens, against the demo and CS2's own map collision, so a covered camera changes side or kind in the plan and never during the capture (`internal/cinematic/external_test.go`).
- A stored camera path belongs to one demo, window and `cinematic.RulesVersion`: raise the version when the camera maths change.
- The simulator proves the script's logic, not the picture. A change to the camera needs one real round.

## Capture pitfalls

- Capture MP4s use AAC by default. The opt-in `ZV_LOSSLESS_CAPTURE_AUDIO=1` uses ALAC for the intermediate audio only. Both must retain the entire video even with a shorter WAV (`TestMuxPreservesEveryVideoFrame`).

- **Capture tail shortfall tolerance** (under Full Demo audio mastering): do not widen `recording.FullDemoTailPadToleranceFrames` (`internal/recording/full_demo_frames.go`). The incident says why.
- **Black first-person capture** and **picture frozen after a round end**: decodable delivery and correct frame counts do not prove the picture shows the game. `recording.FrozenPictureWarnings` is the check. Do not swap it for `freezedetect` or `framemd5`; the incident **frozen picture certified as a good capture** says why.
- **CS2 crashed in the playdemo rewind to tick 0**: after `unplayable_start`, the worker and `zv short` relaunch `zv-recorder` once with `--tick0-demo-copy`. `internal/demostart` writes that copy. The stored demo and its SHA-256 stay the original.
- **A capture hung for 40 minutes, and CS2 without Steam was relaunched**: the recorder's inactivity watchdog ends a running, unverified capture that makes no progress, and a cut wait logs its diagnostics. `capture_stalled` and `steam_not_running` are never relaunched. Do not widen the watchdog or stop a `cs2.exe` this run did not see.
- **Demo scan failures reach the user with their cause**: a `demo_incompatible` scan on a fresh CS2 demo usually means the parser lags a demo-format change. Follow [Demo parser](demo-parser.md) before you touch the parser or the HLAE pin.

Capture needs Steam and CS2 on the machine. Use demo files from outside the repo. The manual check is [Verify in Studio](../skills/verify-in-studio/SKILL.md).

## The player's CS2 settings

Every capture, not only the Full Demo, snapshots the Steam `730/local/cfg` folders in the recovery
journal (`internal/recording/settings_journal.go`) before it patches them. A cancel kills
`zv-recorder`, so its deferred restore never runs: the worker restores after a failed recorder run
and the orchestrator at start (`RestoreCaptureSettings`).
