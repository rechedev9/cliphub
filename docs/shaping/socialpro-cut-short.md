# Slice 1: a Short from Preparar to SocialPro Cut and back

Decision: [ADR 0005](../adr/0005-socialpro-cut-forked-filmcraft.md). Terms: Preparar, Montaje, Capa, SocialPro Cut in [GLOSSARY.md](../../GLOSSARY.md).
Fork: https://github.com/rechedev9/socialpro-cut (from storytold/filmcraft v0.21.0, Apache-2.0 and MIT).

Done when an assistant, with no clicks from the owner, takes a demo to a Short montaje, opens it in SocialPro Cut, changes it there, exports it and finds the video in Mis vídeos linked to its demo. The current Short flow is untouched until step 6.

## Steps, one PR each

1. **Fork baseline** (socialpro-cut repo). Keep upstream `main` as a mirror branch, ours on top. Strip the upstream workflows to one: a Windows x64 release on a `v*` tag that publishes `socialpro-cut.exe`, `socialpro-cut-cli.exe`, the licences, NOTICE and SHA256SUMS (owner's rule: no CI on pushes or PRs). Rename the product, app id, data folder and window title to SocialPro Cut; SocialPro colours and logo from Studio's tokens; credit FilmCraft in About. Tag v0.21.0-spc.1.
2. **Fork: Studio hooks** (socialpro-cut repo). A launch flag to open an OTIO file as a new project; the control channel bound to loopback and refusing a connection without the token Studio passes; an "Exportar a SocialPro Studio" export preset that writes H.264 MP4 into a folder Studio names and posts the result to the orchestrator. Verified by driving the CLI headless on a sample OTIO.
3. **Studio: bundle Cut** (cliphub). A pin file next to `desktop/src/hlae-tool.json`, staged by `desktop/scripts/assemble.mjs` into `build-resources/cut`, checksum verified; `desktop/src/main.ts` starts it on demand on a stable loopback port with a fresh token. Licences land in the installer.
4. **Studio: montaje of a Short** (cliphub). The render path writes, next to the normal output, the clean capture plus each overlay as its own ProRes 4444 capa (HUD, radar, kill feed, badges, subscribe card), the music, and an OTIO timeline with a marker per kill and ClipHub data under `metadata`. Covered by a case in the `internal/pipeline` golden test (no new e2e suite). A route opens it in Cut; Cut's export lands in Mis vídeos linked to the demo and the job.
5. **MCP** (cliphub). In `zv-mcp`: `open_montage`, `cut_export_to_studio`, `cut_screenshot`, `cut_commands`, `cut_execute`, over the open window's control channel or the headless CLI. `serverInstructions` and `docs/studio-mcp.md` rows in the same PR.
6. **Preparar in 9:16** (cliphub, web). One workspace with Medios, Visor, the match timeline and Inspector; "Abrir montaje en SocialPro Cut" and "Render rápido". It replaces the Short flow in one release, only once it covers Auto-Shorts, the death reel, every look option and the one-click render. Sidebar: Inicio, Preparar, Mis vídeos, Consejos, Jugadores FACEIT. Dark, dense, docked panels shared with Cut.

## Open risks

- FilmCraft is alpha and less tested on Windows: step 2 starts with a real CS2 capture (1080p60 H.264) and ProRes 4444 capas opened in the Windows build, before any Studio work.
- ProRes 4444 capas of a 60 s Short are a few GB; the montaje folder is cleaned with the job like other render output.
- Installer from about 189 MB to about 440 MB.
