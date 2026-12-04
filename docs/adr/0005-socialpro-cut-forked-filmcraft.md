---
status: rejected on 2026-12-04, never built
---

# Studio prepares, SocialPro Cut finishes: a fork of FilmCraft ships inside the installer

**Rejected on 2026-12-04.** The owner prefers the editing Studio already does: capture with HLAE and CS2, then cut the Shorts and the Demo completa in Studio itself, with no separate editor. Nothing of this decision was built: the fork is not bundled, `zv-mcp` has no Cut tools, and the slice plan is deleted. PhotoCraft stays a local thumbnail tool on the owner's PC, outside Studio and its installer. What follows is the decision as it was proposed.

The owner wants Studio to edit like Premiere or DaVinci Resolve, specific to CS2. Instead of building a non-linear editor, we fork FilmCraft (MIT or Apache 2.0, pure Rust, every action a command reachable over MCP), maintain the fork ourselves under the name SocialPro Cut, and ship it inside the Studio installer. Studio keeps what only it can do (read the demo, find the plays, capture through HLAE, draw the HUD, the radar and the kill feed) and hands SocialPro Cut a montaje to finish; the one-click render stays for users who do not want to edit.

## Decision

- **Roles.** Studio prepares the montaje; SocialPro Cut is where the user cuts, grades, mixes and exports. Studio's FFmpeg render is not replaced.
- **Fork.** The fork lives in its own repository with its own Windows release. The Studio installer fetches a pinned version at build time, the way the HLAE pin works, and upstream changes arrive as merges in the fork.
- **Name.** The fork ships as SocialPro Cut, with FilmCraft's NOTICE and licences kept and credited in "Acerca de". The licence grants no right to the FilmCraft name.
- **Contract.** Studio hands over one OpenTimelineIO file, with ClipHub data under `metadata`. The fork guarantees that its import keeps everything. No `.fcproj` writer (internal, versioned format) and no FCP7 XML until someone needs it; Resolve opens the same OTIO.
- **Capas.** A Short delivers each overlay as its own ProRes 4444 capa. A Demo completa delivers the clean capture and one capa with the HUD burned in, and splits the capas only when the user asks, because a 40 minute demo at about 1 GB per minute and capa fills a disk.
- **Return.** An "Exportar a SocialPro Studio" preset in the fork tells the orchestrator, and the export lands in Mis vídeos linked to its demo.
- **One MCP.** `zv-mcp` also drives SocialPro Cut; Cut's own MCP server is not registered. Named tools cover the CS2 path (open a montaje, export to Studio, a screenshot of Cut) and a gateway lists and runs any Cut command, so a new command in the fork needs no change in `zv-mcp`. Underneath sits the bundled Cut CLI: `zv-mcp` talks to the open Cut window over its control channel (loopback, a token from Studio) so the user sees each change, and to the headless CLI when no window is open. An assistant with a shell may call the CLI directly.
- **Transition.** The current Short flow stays until Preparar in 9:16 covers all it does, then Preparar replaces it in one release, with no switch.
- **PhotoCraft** gets the same treatment for thumbnails in a second phase, once SocialPro Cut works.

## Considered options

- **Build our own editor in Studio.** Months of work for a worse result than an existing editor.
- **Optional download on first use.** Keeps the installer small, but the owner prefers to own and ship the editor.
- **WebAssembly panel inside Studio.** Decodes on the CPU in the browser and does not hold a 30 minute 1080p60 Demo completa.
- **Replace Studio's render with the editor.** Would port the pipeline golden test, the HUD and the Full Demo cache for no gain to users who want one click.

## Consequences

- The installer grows by about 250 MB, from 189 MB.
- FilmCraft is alpha (its own estimate: about 56% ready for real work, Windows tested less than macOS). Its Windows bugs are now ours to fix in the fork.
