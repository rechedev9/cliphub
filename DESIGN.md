# DESIGN.md — Spatial Dark Studio

Canonical design system contract for **SocialPro Studio** (desktop) and **SocialPro Cut** ([ADR 0005](docs/adr/)). Applies strictly under `html[data-edition="desktop"]`. ClipMind (`data-edition="web"`) keeps the EDGE skin until its own migration phase.

## 1. Visual Identity & Core Principle

**Chrome silencioso y nítido; Escenario espacial en eje Z.**

- **References:** `x.ai` + `raycast` (quiet spatial dark chrome, luminous crisp white primary CTA) + `runwayml` (media-first discipline) + physical Z-depth planes inspired by visionOS / Apple Pro Studio.
- **Dark-only:** Studio desktop ships strictly in dark mode (`#07080a` canvas) with one calibrated density. No light mode toggle, no compact/comfortable density toggle.
- **Media-first:** Video frames, covers, and HUD previews carry the color and contrast. UI chrome stays in neutral dark graphite tones so gameplay never fights neon borders.

## 2. Z-Plane Surface Hierarchy & Tokens (`[data-edition="desktop"]`)

| Layer / Token | Value | Role |
|---|---|---|
| `Z0 · --sp-canvas` | `#07080a` | Base stage canvas behind workspaces and hubs |
| `Z1 · --sp-surface-shell` | `#0d0e11` | Fixed sidebar and 40px topbar |
| `Z2 · --sp-surface-card` | `#131419` | Cards, inspector panels, `Personalizar`, dropzones, list rows |
| `Z3 · --sp-surface-elevated` | `#1b1d24` | Hover states, popovers, `Ctrl+K` palette, Spatial Visor |
| `--sp-rim-light` | `inset 0 1px 0 rgba(255, 255, 255, 0.10)` | Specular zenith rim light on Z2/Z3 top edges |
| `--sp-hairline` | `rgba(255, 255, 255, 0.08)` | 1px structural borders without heavy drop shadows |
| `--sp-hairline-strong` | `rgba(255, 255, 255, 0.16)` | Interactive control borders and active dividers |
| `--sp-ink-1` | `#f4f4f6` | Primary readable text and headings |
| `--sp-ink-2` | `#b7b7c1` | Secondary labels, descriptions, inactive nav items |
| `--sp-ink-3` | `#9696a2` | Metadata, timestamps, keyboard hint keys |
| `--sp-cta-bg` / `--sp-cta-fg` | `#ffffff` / `#07080a` | Solid white primary CTA for unambiguous hierarchy |
| `--sp-brand-pulse` | `#ff5a1f` | SocialPro orange reserved strictly for brand mark, `REC/Grabando`, active render progress, and spatial focus |
| `--sp-success` | `#34d399` | Ready capture state, completed renders |
| `--sp-warning` | `#fbbf24` | Path warnings, stalled hints, retention alerts |
| `--sp-danger` | `#f87171` | Destructive actions, failed renders, offline state |

### Radii

- **Controls** (`Button`, `Input`, `Select`, `SegmentedControl`, badges): `6px` (`--sp-radius-control`)
- **Cards & Inputs** (`Surface`, `MediaCard`, `Dropzone`, stage frames): `10px` (`--sp-radius-card`)
- **Modals & Floating Panels** (`Dialog`, `ConfirmDialog`, `CommandPalette`, popovers): `14px` (`--sp-radius-modal`). `OptionsPanel` is docked to the right edge, so it has square corners.

## 3. Typography & Control Grammar

- **UI Sans:** `Inter` (`--font-inter`, OpenType `cv02`, `ss03`, `font-variant-numeric: tabular-nums`).
- **Monospace:** `IBM Plex Mono` (`--font-plex-mono`) strictly for timecodes, FPS, `CSGO-` share codes, `Ctrl K` shortcuts, and GB storage figures.
- **Type Scale:**
  - Page H1: `20px–22px` (`1.25rem–1.375rem`), weight `600`, tracking `-0.02em`
  - Section H2: `15px–16px`, weight `600`
  - Body: `13px–14px`, weight `400`
  - Meta floor: `12px` minimum (`font-weight: 500`)
- **Sentence case mandatory:** Always write `Crear Short`, `Demo completa`, `Volver a comprobar`. Never uppercase outline labels (`CREAR SHORT`) or wide Saira tracking.
- **4 Button variants only:** `primary` (solid white `#ffffff` with `#07080a` ink), `secondary` (`#1b1d24` with hairline), `ghost` (transparent hover `#1b1d24`), `destructive` (semantic danger tint/border). Never create format-colored CTA buttons.

## 4. Spatial 3D, Ambient Stage Glow & GPU Guardrail (`--shell-depth`)

- **Ambient Stage Glow:** Soft radial halo behind active media (`StageMonitor` / Visor) tinted by `--sp-glow-color` from the active video/map (never static neon).
- **CSS 3D under `--shell-depth`:** Interactive perspective, `rotateX`/`rotateY`, `translateZ`, parallax, and stage glow scale by `--shell-depth` (`1` when window is active and idle).
- **Zero-GPU Capture Mode:** `--shell-depth` immediately drops to `0` when:
  - `html[data-capture-active="true"]` (CS2 + HLAE recording or FFmpeg encoding active)
  - `html[data-window-activity="inactive"]` (window minimized, blurred, or covered)
  - `@media (prefers-reduced-motion: reduce)` or `@media (forced-colors: active)`
- **Windows DPI Text Crispness Invariant:** Text MUST NEVER be placed inside a CSS 3D-rotated container (`rotateX`/`rotateY`/`perspective`). Apply 3D transforms strictly to visual artwork/media layers and place all readable text in flat sibling containers so text stays crisp at 125% and 150% Windows scaling.

## 5. Media & Layout Archetypes

- **Media Contract:** Grids (`MediaCard`) render zero `<video>` elements — use lazy `<img>` posters (`loading="lazy" decoding="async"`). Strictly at most **1 `<video>` element** mounted in the DOM at any time (in the active Visor, the active workspace `StageMonitor`, or the Inicio door under the pointer or with focus). The Inicio doors fall back to stills whenever `--shell-depth` is `0`.
- **4 Mandatory Page Archetypes (`web/components/ds/`):**
  1. `HubLayout`: Uniform `PageHeader` + single-row filter/toolbar + media-first grid or master-detail view (`Mis vídeos`, `Jugadores FACEIT`). `Inicio` is the exception: one question as its H1, three doors with real gameplay (`web/components/inicio/creation-doors.tsx`), one place to drop or paste, and bands below that render only when they have items.
  2. `CreationLayout`: the creation screens. One question per screen, one primary action, and every option behind `Personalizar`. Thin 1-line stepper, then the example of the result on the left (`stage`) and the answer on the right, with an actions card (`actions`) that stays in view. Without a `stage` it is one centered column; `wide` lets that column hold a grid, as in the match picker (`web/components/produce/match-picker.tsx`), whose answers are large map tiles and whose one primary button is `Añadir partida`. No option sits on the screen itself. The one exception is the play selector of the `Jugadas` step of Short: every play of the demo is listed there, with the best already picked, because choosing plays is part of the answer.
  3. `WorkspaceSplitLayout`: the earlier creation screen, with a permanent options inspector next to the stage. Only the steps of a stream after the link, until they move to `CreationLayout`, and the screens with no video to make (analysis, errors) still use it. The link screen and `Buscando tus jugadas` are already on `CreationLayout`. No new screen uses it.
  4. `SettingsLayout`: Left vertical sub-navigation + clean right content panel (`Ajustes`, `Almacenamiento`).
- **`Personalizar` (`OptionsPanel` + `OptionRow`):**
  - It is closed by default and opens over the screen from the right. `OptionsPanelButton` opens it, and `useOptionsPanel` (`web/hooks/use-options-panel.ts`) holds which row is open. A hint on the screen can open it on the row that fixes the problem.
  - Each option is one row with its name and its current value. One row opens at a time.
  - An option that is not available keeps its row and says why there (`unavailable`). It is never hidden or greyed out without a reason.
  - `Escape`, a click outside and `Cerrar` close it, and focus returns to the control that opened it.
  - A row mounts its content only while it is open. Work that must go on with the panel closed, such as reading the team voices, lives in a hook outside the row.
- **Closed DS Catalog (`web/components/ds/`):** `Surface`, `Button`, `Badge`, `PageHeader`, `SectionHeader`, `MetricPill`, `EmptyState`, `MediaCard`, `Dropzone`, `StageMonitor`, `Input`, `Select`, `Switch`, `Slider`, `SegmentedControl`, `ProgressBar`, `Dialog`, `ConfirmDialog`, `OptionsPanel`, `OptionRow`, `OptionsPanelButton`, `HubLayout`, `CreationLayout`, `WorkspaceSplitLayout`, `SettingsLayout`.
- **Desktop Shell (`web/components/shell-desktop/`):**
  - 7 content-creation destinations in 3 groups (`Inicio`, `Mis vídeos` | `Demo completa`, `Short`, `Clips de stream` | `Jugadores FACEIT`) + footer (`Almacenamiento`, `Ajustes`, `Enviar comentarios`, `CaptureReadiness` pill). No `Consejos`, no duplicate `DEMO`/`VOZ` buttons.
  - Fixed `40px` topbar with sidebar toggle, clean breadcrumb (no orange `/`), `Ctrl+K` creation command palette, persistent job activity pill across all 8 routes, and `?` help trigger.

## 6. Prohibitions

- Never introduce a light theme, density switcher, or EDGE neon green/Saira uppercase styling into `[data-edition="desktop"]`.
- Never use the orange slash (`/`) prefix in desktop group labels, breadcrumbs, or page headers.
- Never import from `@/components/records/`, `@/components/studio/`, or `@/components/ui/` inside `web/components/ds/`, `web/components/shell-desktop/`, or migrated desktop routes (enforced by `web/.oxlintrc.json`).
- Never hardcode hex colors inside `web/components/ds/*` or `web/components/shell-desktop/*` (consume CSS custom properties/tokens defined in `web/app/desktop-spatial.css`).
- Never use `backdrop-filter` on scrollable containers or permanent `will-change` on grid items.
- Never mount multiple `<video>` elements simultaneously or put text inside 3D-rotated elements.
