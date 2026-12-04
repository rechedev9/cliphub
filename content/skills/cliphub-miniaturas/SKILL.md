---
name: cliphub-miniaturas
description: Make a ClipHub YouTube thumbnail using image-generator and PhotoCraft (photocraft MCP / photocraft-cli). Long-form 16:9 POVs use a hybrid EDCS-info + cinematic 3D style with live editable PSD type layers and Photoshop layer styles; 9:16 Shorts use a clean bysTaXx cinematic style with a real CS2 killfeed in perspective. Use whenever a ClipHub video needs its thumbnail ("miniatura", "portada"), or a player's reference photo is missing.
---

# ClipHub thumbnails (PhotoCraft)

**Mandatory rule:** ALL thumbnails (16:9 POV, 9:16 Short, or any custom YouTube thumbnail) are composed and exported in **PhotoCraft** (via the headless `photocraft` MCP server or `%USERPROFILE%\tools\photocraft\photocraft-cli.exe`). Do not use GIMP or `thumb.ts` / ffmpeg to composite thumbnails.

Every thumbnail is built in two stages:

1. **Cinematic base (`image-generator` subagent):** using a real front-facing reference photo of the player, generate a hyper-saturated 3D-composite CS2 scene with the player's real face, their current team jersey, their actual/popular pro weapon skin firing with muzzle flash, sparks, smoke and brass shells, dual cyan + golden-orange rim lighting, and the blurred CS2 map behind them. **Zero AI text, zero AI killfeed, zero HUD, zero watermarks.**
2. **Native PSD composition & export (`photocraft` MCP / `photocraft-cli`):** resize to exact dimensions (`image.imageSize`), sharpen (`filter.sharpen.smartSharpen`), add non-destructive adjustment layers (`layer.newAdjustmentLayer.vibrance`, `layer.newAdjustmentLayer.curves`), add live editable text layers (`type.create`) with Photoshop layer styles (`gradientOverlay`, `stroke`, `outerGlow`, `dropShadow`) or place the CS2 killfeed layer, save the editable `.psd`, and export the final `.jpg` (quality 95, always under YouTube's 2 MB limit).

Every word, stat, weapon, and killfeed entry on a thumbnail must be a verified fact from the demo (`get_match`, `match_metrics`, `get_round`, `list_moments`) or HLTV.

## The two styles (split by format â€” definitive 2026-12-04)

### 1. Long-form Full Demo POV (16:9, `1920x1080`) â€” Hybrid EDCS Info + ClipHub Cinematic 3D
Long POV viewers decide in 0.3 seconds on mobile whether to invest 30+ minutes. Give them instant utility on top of cinematic 3D art:

- **Left half:** large sharp medium-closeup of the real player in their current team jersey, cyan rim light on the left, warm golden-orange rim light on the right.
- **Lower-right foreground:** the player's actual pro weapon skin (e.g. ropz's `M4A4 | Eye of Horus`, donk's `AK-47`, ZywOo's `AWP`) firing with blazing embers, smoke and flying brass shells.
- **Upper/mid-right info stack (live PhotoCraft `type.create` layers with Photoshop layer styles, zero overlap with face or weapon):**
  1. **Player name (`Text_Player`):** bold uppercase white (`Saira ExtraBold` or `Impact`), outside dark stroke (`#0B0D12`), drop shadow.
  2. **K-D scoreline (`Text_Kills` + `Text_Deaths`, oversized):** kills in vivid red `gradientOverlay` (`#FF6450 â†’ #CC0E18`) + thick outside stroke `#0B0D12` + red `outerGlow` (`#FF2424`) + `dropShadow`; hyphen and deaths in crisp white (`-21`) with outside stroke + `dropShadow`. **Negative K-D rule:** if kills < deaths, leave K-D off and highlight the verified play hook or ADR instead.
  3. **Verified stat line (`Text_Stats`):** gold `gradientOverlay` (`#FFF2A6 â†’ #FF8C00`) + outside stroke + subtle gold `outerGlow` + `dropShadow` (`86 ADR  â€¢  16-13 OT`, or verified HLTV Rating / FACEIT ELO when available).
  4. **Map name (`Text_Map`):** bold uppercase white (`CACHE`, `MIRAGE`, etc.) + outside stroke + subtle red `outerGlow` + `dropShadow`.
- **Optional top-left badge:** `+VOICE`, `+INPUTS`, or `+INPUTS & COMMS` only when the video actually carries them (never `+INPUTS` on Tournament HUD).

### 2. Shorts (9:16, `1080x1920`) â€” bysTaXx Cinematic + Top Hook + Real CS2 Killfeed
Give Shorts viewers instant context on the channel Shorts grid and search shelf without cluttering the frame:

- **Top safe zone above the player's head (STRICT `y >= 215 px` to `y <= 390 px` â€” NEVER place any text above `y = 210` because YouTube's Shorts channel grid crops `y = 0..175`):**
  1. **Player + map line (`Text_PlayerMap`, `y â‰ˆ 222..270`):** bold uppercase white-to-pale-gold (`ROPZ  â€¢  CACHE`, `Saira`, outside dark stroke `#0B0D12`, drop shadow).
  2. **2-word play hook (`Text_Hook`, oversized, `y â‰ˆ 280..385`):** vivid red `gradientOverlay` (`#FF6450 â†’ #CC0E18`) + thick outside stroke `#0B0D12` + red `outerGlow` (`#FF2424`) + `dropShadow` (e.g. `SMOKE 2K`, `1V2 CLUTCH`, `FAST AK 4K`), stopping cleanly above the player's hair.
- **Center / lower foreground:** sharp portrait of the real player in their current team jersey holding/aiming their pro weapon skin firing with muzzle flash, sparks, smoke and brass shells over the blurred CS2 map with dual cyan + golden-orange rim lighting.
- **Lower-right (inside safe band `y = 200..1720`, placed via `doc_place` Smart Object):** real CS2 killfeed in 3D perspective (dark translucent rows, `#FF2626` border and red outer glow) showing the exact verified kills of the Short: authentic weapon silhouette, smoke/wallbang/headshot icons, and real victim names with accurate CS2 side colors (CT blue `#6CC4FF`, T gold `#FFD15C`).

## 1. Player reference photo & weapon skin

1. Check `%USERPROFILE%\Videos\cliphub-youtube\players\<player>.png` (or cached reference photo).
2. If missing, fetch a clean, sharp, front-facing photo of the player from Wikimedia Commons (`Category:<Player>`) or HLTV via the `browser` subagent. Inspect it with `read_file` to verify facial clarity.
3. Check the player's actual pro weapon skin (for example `M4A4 | Eye of Horus` for ropz) or the most iconic CS2 skin for the weapon used in the featured round, and verify the exact weapon from `get_round` (`m4a1` = M4A4, `m4a1_silencer` = M4A1-S, `ak47` = AK-47, `awp` = AWP).

## 2. Cinematic base (`image-generator`)

Generate the 16:9 POV base and 9:16 Short base in parallel with Antigravity's `image-generator` subagent, passing the player's reference photo path:

- **16:9 POV prompt rules:** left-center portrait of `<player>` (exact facial likeness, serious locked-in expression, current team jersey with no readable sponsor text); lower-right foreground firing `<weapon skin>` with muzzle flash, sparks, smoke and brass shells; blurred `<Map>` background from the table below; cyan left + golden-orange right rim lighting; **clean dark negative space in the upper/mid-right** for the 4-line info stack. Zero text, letters, numbers, killfeed, HUD or watermarks.
- **9:16 Short prompt rules:** centered upper-middle portrait of `<player>` in current team jersey holding/aiming `<weapon skin>` firing across the lower frame; blurred `<Map>` background; dual cyan + golden-orange rim lighting; **clean dark breathing room in the lower-right** for the CS2 killfeed. Zero text, letters, numbers, killfeed, HUD or watermarks.

Inspect every generated base with `read_file` before moving to PhotoCraft. Regenerate (up to 3 tries) if any AI text, fake killfeed, wrong jersey or distorted face appears.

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
| Cache | Soviet industrial concrete warehouse, B site pillars, weathered crates, smoky atmosphere |

## 3. Native PSD composition & export in PhotoCraft

- **Binary & MCP:** `%USERPROFILE%\tools\photocraft\photocraft-cli.exe` (configured in Antigravity `mcp_config.json` as `photocraft` headless MCP; GUI app at `%USERPROFILE%\tools\photocraft\photocraft.exe` for manual inspection/tweaks).
- **Fonts:** `Saira ExtraBold` and `IBM Plex Mono SemiBold` installed in `%LOCALAPPDATA%\Microsoft\Windows\Fonts` (fallback: `Impact`).
- **Standard headless pipeline (`photocraft` MCP or `photocraft-cli run`):**
  1. Open the approved cinematic base and run `image.imageSize` (`1920x1080` for POV, `1080x1920` for Short).
  2. Apply `filter.sharpen.smartSharpen` (`amount: 55, radius: 1.6, reduceNoise: 10`).
  3. Add non-destructive adjustment layers: `layer.newAdjustmentLayer.vibrance` (`vibrance: 22, saturation: 10`) and `layer.newAdjustmentLayer.curves` (`points: [[0,0],[58,48],[196,210],[255,255]]`).
  4. **For 16:9 POV:** create live `type.create` layers (`Text_Player`, `Text_Kills`, `Text_Deaths`, `Text_Stats`, `Text_Map`) and attach `layer.layerStyle.gradientOverlay`, `stroke`, `outerGlow`, and `dropShadow` to each.
  5. **For 9:16 Short:** place the transparent 3D-perspective CS2 killfeed overlay layer (`doc_place` / `file.placeEmbedded`) over the lower-right safe band.
  6. Save editable `.psd` to `<map folder>\pov_thumb.psd` or `<map folder>\short-<round>_thumb.psd`.
  7. Export flat `.jpg` (quality 95, confirm < 2 MB for YouTube) via `doc_export` or `photocraft-cli convert <file.psd> <file.jpg> --quality 95`.
- **Visual QA:** inspect every exported `.jpg` with `read_file` at phone size before using or uploading it. Confirm zero overlap over face or weapon, crisp readability, and 100% factual accuracy.
