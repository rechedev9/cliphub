---
status: accepted
---

# The Cinemática is a deterministic plan rendered with FFmpeg in Go, not a port of the Python kit

The owner's two long edits (the Ax1Le ace and the Singapore final) were directed by hand in Python: per-map camera coordinates, counters and impact positions marked by hand, per-pixel effects in NumPy and OpenCV, and SciPy curves. Studio gains a Cinemática mode that learns from that kit but does not reproduce it. The plan of a Cinemática (bajas, cameras, order, shot lengths, speed curve, accents, cards and mix) comes from fixed rules over the demo data, the user's options and the chosen track: the same inputs give the same plan and the same video. The user changes an option, never a single shot.

## Decision

- **Rules, not direction.** Cameras are placed relative to the player and the victims from parsed positions. No camera depends on absolute map coordinates or on player or match names, so the hand-placed shots of the Ax1Le ace are not carried over.
- **Two pasadas, scheduled by the demo.** HLAE's per-frame view hook places a free camera that ignores walls. Go precomputes the player's smoothed path from the parser and writes it into the capture script as data; the script only interpolates. One POV pasada and one external pasada cover the round, and the external pasada switches between frontal, hombro and contraplano on ticks relative to each baja, never on music beats, so a new track or tempo re-renders without a new capture.
- **Occlusion is checked, not hoped for.** Go casts a ray from each external camera sample to the player's eyes against the map's physics mesh (`internal/mapgeo`) and the smokes from the demo, then falls back in a fixed order: mirrored side, next kind of plano, POV. The plan records each fallback. The check needs the undecimated collision with its ceilings, which `ExtractPhysics` drops for the Replay. Without the map's mesh the external planos are hombro only, and the plan says so.
- **Go and FFmpeg render it.** The speed curve is computed in Go and applied as constant-speed pieces read from a 120 fps capture. Grade, grain with a fixed seed, zoom punch, channel shift, flash, shake and ASS cards are FFmpeg filters. The radial wave and the particles of the kit are left out, because they need per-pixel work and `.claude/rules/render-editor.md` forbids a Python runtime for overlays.
- **The kit stays outside the repository.** Its renderer is a private reference on the owner's PC, not an oracle in tests, and there is no pixel parity with its masters. Its music, demos, raw takes and Python wheels never enter Git or the installer; a Cinemática uses Studio's music catalog, with the tempo detected from the track instead of a fixed 140 BPM.

## Considered options

- **Bundle the Python renderer as a versioned subprocess.** It reproduces the masters, but adds a second render stack, a runtime download for every user and per-shot data that only a person can author.
- **Reproduce the 69 segments of the final with PSNR checks.** It proves parity with one edit, not that the mode works on another demo, and it needs the comparison scripts the repository does not add.
