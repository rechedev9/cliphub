---
name: cliphub-miniaturas
description: Make a ClipHub YouTube thumbnail using image-generator and GIMP 3.2 via the gimp MCP. Long-form 16:9 POVs use a hybrid EDCS-info + cinematic 3D style; 9:16 Shorts use a clean bysTaXx cinematic style with a real CS2 killfeed in perspective. Use whenever a ClipHub video needs its thumbnail ("miniatura", "portada"), or a player's reference photo is missing.
---

# ClipHub thumbnails (GIMP MCP)

**Mandatory rule:** ALL thumbnails (16:9 POV, 9:16 Short, or any custom YouTube thumbnail) are composed and exported in **GIMP 3.2 via the `gimp` MCP**. Do not use `thumb.ts` / ffmpeg to composite thumbnails.

Every thumbnail is built in two stages:

1. **Cinematic base (`image-generator` subagent):** using a real front-facing reference photo of the player, generate a hyper-saturated 3D-composite CS2 scene with the player's real face, their current team jersey, their actual/popular pro weapon skin firing with muzzle flash, sparks, smoke and brass shells, dual cyan + golden-orange rim lighting, and the blurred CS2 map behind them. **Zero AI text, zero AI killfeed, zero HUD, zero watermarks.**
2. **Layered composition & export (`gimp` MCP):** open the base in GIMP 3.2, scale to exact resolution, apply contrast/saturation/sharpen polish, add the crisp overlay layer (info stack for 16:9 POV; real CS2 killfeed for 9:16 Short), save the editable `.xcf`, and export the final `.jpg` (quality 95, always under YouTube's 2 MB limit).

Every word, stat, weapon, and killfeed entry on a thumbnail must be a verified fact from the demo (`get_match`, `match_metrics`, `get_round`, `list_moments`) or HLTV.

## The two styles (split by format â€” definitive 2026-12-04)

### 1. Long-form Full Demo POV (16:9, `1920x1080`) â€” Hybrid EDCS Info + ClipHub Cinematic 3D
Long POV viewers decide in 0.3 seconds on mobile whether to invest 30+ minutes. Give them instant utility on top of cinematic 3D art:

- **Left half:** large sharp medium-closeup of the real player in their current team jersey, cyan rim light on the left, warm golden-orange rim light on the right.
- **Lower-right foreground:** the player's actual pro weapon skin (e.g. ropz's `M4A4 | Eye of Horus`, donk's `AK-47`, ZywOo's `AWP`) firing with blazing embers, smoke and flying brass shells.
- **Upper/mid-right info stack (subtle 3D perspective, `Saira ExtraBold`, zero overlap with face or weapon):**
  1. **Player name:** bold uppercase white (`ROPZ`, `DONK`, `ZYWOO`), crisp dark outline + deep shadow.
  2. **K-D scoreline (oversized):** kills in vivid red vertical gradient with subtle red glow (`#FF5E4D â†’ #FF2424 â†’ #CC0E18`), hyphen and deaths in crisp white (`29-21`). **Negative K-D rule:** if kills < deaths, leave K-D off and highlight the verified play hook or ADR instead.
  3. **Verified stat line:** gold vertical gradient (`#FFF2A6 â†’ #FFC837 â†’ #FF8C00`) with dark outline (`86 ADR â€¢ 16-13 OT`, or verified HLTV Rating / FACEIT ELO when available).
  4. **Map badge:** bold uppercase white (`CACHE`, `MIRAGE`, etc.) inside a sleek dark translucent pill with a solid `#FF2626` red left accent bar.
- **Optional top-left badge:** `+VOICE`, `+INPUTS`, or `+INPUTS & COMMS` only when the video actually carries them (never `+INPUTS` on Tournament HUD).

### 2. Shorts (9:16, `1080x1920`) â€” Pure bysTaXx Cinematic + Real CS2 Killfeed
Shorts viewers scroll visually; avoid cluttered text blocks and let the scene + real killfeed carry the CTR:

- **Center / upper-middle:** sharp portrait of the real player in their current team jersey over the blurred CS2 map with dual cyan + golden-orange rim lighting.
- **Lower foreground:** the player holding/aiming their pro weapon skin firing with muzzle flash, sparks, smoke and brass shells.
- **Lower-right (inside safe band `y = 200..1720`):** real CS2 killfeed in 3D perspective (dark translucent rows, `#FF2626` border and red outer glow) showing the exact verified kills of the Short: authentic weapon silhouette, smoke/wallbang/headshot icons, and real victim names with accurate CS2 side colors (CT blue `#6CC4FF`, T gold `#FFD15C`).
- **Zero cluttered text** on top.

## 1. Player reference photo & weapon skin

1. Check `%USERPROFILE%\Videos\cliphub-youtube\players\<player>.png` (or cached reference photo).
2. If missing, fetch a clean, sharp, front-facing photo of the player from Wikimedia Commons (`Category:<Player>`) or HLTV via the `browser` subagent. Inspect it with `read_file` to verify facial clarity.
3. Check the player's actual pro weapon skin (for example `M4A4 | Eye of Horus` for ropz) or the most iconic CS2 skin for the weapon used in the featured round, and verify the exact weapon from `get_round` (`m4a1` = M4A4, `m4a1_silencer` = M4A1-S, `ak47` = AK-47, `awp` = AWP).

## 2. Cinematic base (`image-generator`)

Generate the 16:9 POV base and 9:16 Short base in parallel with Antigravity's `image-generator` subagent, passing the player's reference photo path:

- **16:9 POV prompt rules:** left-center portrait of `<player>` (exact facial likeness, serious locked-in expression, current team jersey with no readable sponsor text); lower-right foreground firing `<weapon skin>` with muzzle flash, sparks, smoke and brass shells; blurred `<Map>` background from the table below; cyan left + golden-orange right rim lighting; **clean dark negative space in the upper/mid-right** for the 4-line info stack. Zero text, letters, numbers, killfeed, HUD or watermarks.
- **9:16 Short prompt rules:** centered upper-middle portrait of `<player>` in current team jersey holding/aiming `<weapon skin>` firing across the lower frame; blurred `<Map>` background; dual cyan + golden-orange rim lighting; **clean dark breathing room in the lower-right** for the CS2 killfeed. Zero text, letters, numbers, killfeed, HUD or watermarks.

Inspect every generated base with `read_file` before moving to GIMP. Regenerate (up to 3 tries) if any AI text, fake killfeed, wrong jersey or distorted face appears.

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

## 3. Composition & export in GIMP 3.2 (`gimp` MCP)

1. **Preflight:** call `gimp.check_server`. If `connected` is `false`, ask the user to open GIMP and run **Tools > MCP > Start MCP Server** (or launch GIMP 3.2 if closed).
2. **Fonts:** `Saira ExtraBold` and `IBM Plex Mono SemiBold Regular` live in `%APPDATA%\GIMP\3.2\fonts` (copied from this skill's `fonts\` folder + `Gimp.fonts_refresh()` if missing).
3. **Prepare transparent overlay PNG** (exact canvas size `1920x1080` for POV info stack or `1080x1920` for Short CS2 killfeed) so perspective transforms, gradients, outlines and SVG weapon/HS/smoke icons are pixel-sharp.
4. **Assemble in GIMP (`gimp` MCP):**
   - `open_image` on the approved cinematic base.
   - `scale_image` to `1920x1080` (POV) or `1080x1920` (Short) with `cubic` interpolation.
   - Polish base: `adjust_brightness_contrast` (`brightness: 3, contrast: 14`), `adjust_hue_saturation` (`saturation: 12`), `sharpen` (`amount: 0.45, radius: 2.0`).
   - `open_image_as_layer` with the transparent overlay PNG (`POV_Info_EDCS_Pro` or `CS2_Killfeed_R<round>`, `position: 0`).
   - `save_xcf` to `<map folder>\pov_thumb.xcf` or `<map folder>\short-<round>_thumb.xcf` so every layer stays editable.
   - `export_image` (`format: "jpg"`, `quality: 95`, `flatten: true`) to `<map folder>\pov_thumb.jpg` or `<map folder>\short-<round>_thumb.jpg` (confirm file size < 2 MB for YouTube).
5. **Visual QA:** inspect every exported `.jpg` with `read_file` at phone size before using or uploading it. Confirm zero overlap over face or weapon, crisp readability, and 100% factual accuracy.
