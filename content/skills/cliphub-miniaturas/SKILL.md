---
name: cliphub-miniaturas
description: Make a ClipHub YouTube thumbnail in the LOVE CS 2 style using GIMP and the gimp MCP. It combines a generated CS2 map background (via Antigravity's image-generator subagent), the player's real HLTV portrait and typography/effects composed in GIMP (via the gimp MCP), for a POV or a Short. Use whenever a ClipHub video needs its thumbnail ("miniatura", "portada"), or a player's portrait is missing.
---

# ClipHub thumbnails (GIMP MCP)

**Mandatory rule:** ALL thumbnails (16:9 POV, 9:16 Short, or any custom YouTube thumbnail) are composed and exported in **GIMP via the `gimp` MCP**. Do not use `thumb.ts` / ffmpeg to composite thumbnails.

A thumbnail has three layers, and each comes from one place:

1. **The scene**: a background generated via the `image-generator` subagent (the map, no people and no text).
2. **The player**: their real HLTV photo, `%USERPROFILE%\Videos\cliphub-youtube\players\<player>.png`.
3. **The composition, effects & words**: built and exported in **GIMP via the `gimp` MCP** (rim light, shading, map box, pills, gradient outlines and shadows), every word a fact proved by the demo or the HLTV match page.

Faces and words always come from layers 2 and 3. Antigravity's native `image-generator` subagent is used only to generate the Layer 1 background scene.

## The look

[LOVE CS 2](https://www.youtube.com/@LOVE_CS_2/videos) is the art direction: a large player cutout,
a vivid CS2 action scene and one large gold statistic, made with original artwork and ClipHub
typography. This look beats the muted ClipHub brand style for these images.

- The portrait is large in the foreground, with a warm orange rim light that separates it from the
  scene. In 16:9 the player stands on one side and the action on the other. In 9:16 the image is
  built around the player, and the text keeps clear of the edges.
- Three large texts in bold Saira with a dark outline: the player's name in gold, the FACEIT ELO in
  FACEIT orange, and one verified hook in gold. A POV's hook is the K-D (`22-8`); a Short's is its
  play (`ACE`, `1V3`, `3K`). Only the map stays small, in a box at the top left.
- A POV also shows its best verified play and what the video carries. `--play` takes the Short's
  `hook` from `map.json`, or a 3K, 4K, ace or clutch the chapters prove, in at most 3 short words
  (`USP TRIPLE`, `1V2 CLUTCH`). `--extras inputs` draws a red `+ INPUTS` pill on every Focus POV,
  and `--extras comms` draws `+ INPUTS & COMMS` only when the video carries team voices.
- With a negative K-D, the K-D stays off the thumbnail.

## 1. The portrait

Each player's portrait is fetched once and kept in `players\<player>.png`. A player with no HLTV
photo (a streamer such as m3wsu or StRoGo) has none, and gets `--portrait none`. HLTV's grey
silhouette (about 12 KB) is not a photo.

1. Using the `browser` subagent, open `https://www.hltv.org/player/<hltv_player_id>/x` and download
   the `img.player-summary-stat-box-left-bodyshot` PNG image (for example, by triggering a blob
   download of `img.src` as `p.png` and reporting the downloaded file path and byte size).
2. Verify the downloaded PNG's first 8 bytes match the PNG signature `89 50 4E 47 0D 0A 1A 0A` (and
   confirm it is not HLTV's ~12 KB grey silhouette).
3. Move the file to `%USERPROFILE%\Videos\cliphub-youtube\players\<player>.png` and inspect it with
   `read_file`: the jersey should match the player's team.

When the download fails or HLTV blocks the page, the portrait stays pending; say so in the report. A
portrait that is still missing when the thumbnail is due means `--portrait none` for that video.

## 2. The background, with `image-generator`

Generate Layer 1 directly with Antigravity's `image-generator` subagent (no browser tab or external
web UI needed):

1. Invoke `image-generator` with the prompt below, specifying `16:9` for a POV or `9:16` for a Short,
   and filling in `<Map>` and `<look>` from the table below.
2. Inspect the generated image with `read_file`. A person, a word or a logo means one new image (a
   bombsite letter painted on a wall is fine). After three tries, the thumbnail waits for the next
   run; report it.
3. Copy or move the approved image into the map folder as `pov_bg.jpg` or `short-<round>_bg.jpg`.

> Original YouTube gaming thumbnail background, <16:9 | 9:16>, Counter-Strike 2 map <Map>: <look>.
> Recognizable map geometry, vivid saturated color, crisp contrast, first-person action on the far
> side, and warm orange light from a small burst or sparks. Show first-person equipment only when
> it fits the featured play. <POV: Leave room for a large real player cutout on the left and a
> big statistic along the bottom. | Short: Focus the scene around the center, with room for the
> player cutout and a large lower-middle statistic.> No visible people, fake HUD, letters, numbers,
> logos or watermark.

| Map | Look |
|---|---|
| Mirage | sandstone Moroccan town, arches, palm trees, wooden boxes |
| Inferno | Italian village, terracotta roofs, bell tower, narrow streets |
| Nuke | nuclear plant, cooling silos, steel catwalks, industrial yard |
| Dust2 | desert town, sand-colored walls, blue wooden doors |
| Ancient | jungle temple ruins, Mayan stone carvings, vines |
| Anubis | Egyptian canals, sandstone temples, palm trees |
| Train | rail yard, freight trains, concrete platforms |
| Overpass | canal park under a highway bridge, graffiti |
| Vertigo | skyscraper under construction, scaffolding, city skyline |
| Cache | abandoned warehouse yard, Soviet concrete buildings |

## 3. Composition, effects & words in GIMP (`gimp` MCP)

Every thumbnail is assembled in **GIMP 3.2** through the `gimp` MCP server (never `thumb.ts`):

### Preflight & Fonts
1. Call `gimp.check_server` first. If `connected` is `false`, ask the user to open GIMP and run **Tools > MCP > Start MCP Server**.
2. Fonts installed in `%APPDATA%\GIMP\3.2\fonts`:
   - **`Saira ExtraBold`**: player name, FACEIT ELO, play hook, main stat/hook, and `+ INPUTS` pill.
   - **`IBM Plex Mono SemiBold Regular`**: map label inside the top-left kill-feed box.
   - If `list_fonts` does not show them, copy `*.ttf` from this skill's `fonts\` folder into `%APPDATA%\GIMP\3.2\fonts` and run `Gimp.fonts_refresh()` via `call_api`.

### Canvas & Layout
- **POV (`16:9`):** `new_canvas` `1920x1080` (`pov_thumb.png`).
  - Portrait on the left (`x ≈ 20`, width `~860 px`, head & shoulders framed cleanly).
  - Map kill-feed box top-left (`x = 40, y = 40, h = 110`).
  - Optional `+ INPUTS` / `+ INPUTS & COMMS` red pill directly under the map box (`x = 40, y = 172, h = 84`) — only for Focus HUD POVs, never Tournament HUD.
  - Right column (`x = 880..1880`): player name near top (`cy ≈ 150`), optional `<elo> ELO` below it (`cy ≈ 390`), verified play hook (`cy ≈ 420` without ELO / `cy ≈ 625` with ELO), and main gold hook near bottom-right (`x = 600..1880, cy ≈ 905`, slightly overlapping the portrait's shoulder). Without a portrait, center the text across the canvas.
- **Short (`9:16`):** `new_canvas` `1080x1920` (`short-<round>_thumb.png`).
  - Keep all text inside **`y = 200..1720`** (the band visible in YouTube's Shorts grid), and start the top-left map box at `y = 310` (so TikTok's 3:4 grid `y = 240..1680` shows it whole).
  - Portrait centered along the bottom (`width ~940 px`); main hook above the player's head (`cy ≈ 1090`), player name (`cy ≈ 560`), optional `<elo> ELO` (`cy ≈ 780`).

### Layer Stack & Styling (LOVE CS 2 look)
1. **Background (`open_image_as_layer`):** import `pov_bg.jpg` or `short-<round>_bg.jpg` filling the canvas (`1920x1080` or `1080x1920`), boost vibrancy lightly (`adjust_hue_saturation` / `adjust_brightness_contrast`), and add a subtle bottom dark gradient overlay (`0%` opacity at mid-height to `~65%` black at bottom) so bottom typography pops.
2. **Player cutout + warm rim light (`open_image_as_layer`):** import `players\<player>.png`. Behind the portrait layer, create a wide orange rim halo (`#FF7814`, blurred ~26 px) and a tight gold edge glow (`#FFCD6E`, blurred ~5 px) derived from the portrait's alpha silhouette (via `duplicate_layer` / `apply_gaussian_blur` / `call_api` or `apply_drop_shadow`).
3. **Typography & badges (`add_text` + `call_api` / `apply_drop_shadow`):**
   - **Map box:** dark fill `#0B0B0D` (~82% opacity), `5 px` `#E0242B` red frame, `IBM Plex Mono SemiBold Regular` text in `#FFC52E`.
   - **Extras pill (POV Focus HUD only):** `#E0242B` (~95% opacity) fill, `4 px` `#160600` border, `Saira ExtraBold` white text with drop shadow.
   - **Large display text (`Saira ExtraBold`, capitals, A-Z / 0-9 / `. % ! ? -`, max 5 words POV / 3 words Short):**
     - **Gold gradient (name & main hook):** vertical `#FFF4B8 → #FFC52E → #FF7A00` fill, dark outline `#160600`, drop shadow `black` ~75% opacity.
     - **FACEIT orange (`<elo> ELO`, FACEIT matches only):** vertical `#FFD2A0 → #FF7A1A → #FF4500`, dark outline `#160600`, drop shadow. Omit if ELO cannot be read.
     - **Play hook (POV only, e.g. `FAST AK 4K`):** vertical `#FFFFFF → #FFE2E2 → #FF4A4A`, dark outline `#160600`, drop shadow.
   - **Negative K-D rule:** with a negative K-D, keep the K-D off the thumbnail.
4. **Save & Export:**
   - Optionally save the layered source with `save_xcf` (`pov_thumb.xcf` / `short-<round>_thumb.xcf`) if further tweaks are expected.
   - Export the final flat PNG with `export_image` (`format: "png"`, `flatten: true`) to `<map folder>\pov_thumb.png` or `<map folder>\short-<round>_thumb.png`.
   - Close the canvas (`close_image`) once exported and verified.

Look at every exported PNG at phone size (`read_file` or `get_image_bitmap`) before it is used. Every word on it must be true for that video.
