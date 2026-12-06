# SocialPro Studio — Arquitectura Frontend y Sistema de Diseño

| Campo | Valor |
| :--- | :--- |
| **Estado** | `Shaped — Ready for Slicing` |
| **Fecha** | 2026-12-06 |
| **Escala y Apetito** | Tier 1 (Desktop Local-First) — migración incremental por cortes verticales (strangler) |
| **Equipo y Presupuesto Operativo** | Equipo pequeño (1 propietario + agentes IA); mantenimiento bajo y cero infraestructura cloud adicional |
| **Stack Principal** | Next.js 16 (standalone en Electron), React 19, TypeScript, Tailwind CSS v4, Radix UI, Go `zv-orchestrator` local (`127.0.0.1`) |
| **Referencia de código base** | `main` (`5982bd02`, SocialPro Studio 5.40.0 + ADR 0005 SocialPro Cut) |

---

## 1. Resumen Ejecutivo y Planteamiento del Problema

- **Problema:** SocialPro Studio (la app de escritorio Windows para crear contenido de CS2) arrastra una interfaz confusa nacida de mezclar el skin EDGE de analítica táctica con flujos de creación de vídeo. Hoy conviven 6 colores de acento compitiendo en pantalla, tipografía ancha Saira con botones outline en mayúsculas, 4 patrones de cabecera distintos, 3 capas solapadas de primitivas UI (`ui/`, `records/`, `studio/`), 12+ bucles de polling independientes y una pantalla `Inicio` reducida a 3 tarjetas repetidas del sidebar sobre un vacío negro.
- **Solución Propuesta:** Rediseñar de forma coherente los tres niveles del frontend de SocialPro Studio desktop — (1) Arquitectura de Información y flujos (con un `Inicio` útil como centro de mando y retirando `Consejos`), (2) un `DESIGN.md` nuevo y canónico inspirado en `raycast` + `linear.app` + disciplina media-first de `runwayml` (dark-only, neutro, sin EDGE, compartido con SocialPro Cut) y (3) arquitectura técnica limpia en `web/` — ejecutado de forma incremental sin romper ClipMind ni el backend Go.
- **Prioridades Arquitectónicas Clave:**
  1. Claridad inmediata de navegación y flujos (un creador nuevo entiende qué hacer en menos de 3 segundos sin tour de 15 capítulos).
  2. Coherencia visual absoluta y media-first (el chrome desaparece en grises neutros oscuros con 1 sola jerarquía de CTA para que los vídeos, miniaturas y HUDs sean protagonistas).
  3. Eficiencia real en Electron bajo captura de CS2 (cero trabajo innecesario de GPU/CPU cuando `data-capture-active="true"` o la ventana está inactiva).
- **Top 3 Costuras de Riesgo Arquitectónico:**
  1. **Arquitectura de Información y unificación de entrada**: convertir `Inicio` en centro de mando real, eliminar duplicidades entre sidebar, pie (`DEMO`/`VOZ`) y pantallas casi gemelas (`Demo completa` vs `Short`).
  2. **Capa unificada de estado vivo y sincronización con `zv-mcp`**: reemplazar los 12+ `setInterval`/`startPollLoop` desconectados por una fuente única que respete el presupuesto de GPU durante captura.
  3. **Gobierno del `DESIGN.md` y consolidación de capas UI (`ui/`, `records/`, `studio/`)** mediante migración strangler sobre `web/` sin romper la edición web (**ClipMind**).

---

## 2. Alcance y No-Objetivos (Non-Goals)

### En Alcance (v1 — SocialPro Studio Desktop)
- **Secciones rediseñadas:** `Inicio`, `Demo completa`, `Short`, `Clips de stream`, `Mis vídeos` (incl. **Visor** y `Preparar publicación`), `Jugadores FACEIT`, `Almacenamiento` y `Ajustes`.
- **Retirada limpia:** eliminar `Consejos` (`/ideas`) del sidebar y de la experiencia desktop (absorbiendo tips útiles solo donde aporten valor contextual en `Preparar publicación`).
- **Nuevo `DESIGN.md` canónico:** sustituye por completo el skin EDGE actual en Studio desktop y sirve como contrato compartido de tokens para **SocialPro Cut** (ADR 0005).
- **Arquitectura frontend en `web/`:** shell desktop limpio, capa unificada de primitivas y layout de página, y gestión coherente de estado/polling para flujos de creación.
- **Alineación con ADR 0005:** dejar la arquitectura de shell, tokens y workspace lista para la futura integración de `Preparar` y el salto a **SocialPro Cut**.

### Explícitamente Fuera de Alcance (Non-Goals v1)
- **ClipMind (edición web / Analizar):** permanece intacto en esta fase; `web/` sigue sirviendo ambas ediciones vía `edition-routes.ts`.
- **`landing/` y `widepeek/`:** productos separados fuera de esta arquitectura.
- **Modo claro y densidad doble en Studio desktop:** v1 es estrictamente **dark-only** con **una única densidad calibrada**.
- **Cambios en backend Go, SQLite o herramientas `zv-mcp`:** el corte y rediseño son estrictamente en el frontend `web/` de desktop (los endpoints y herramientas MCP siguen funcionando sin regresión).
- **Soporte móvil/tablet:** SocialPro Studio es una aplicación de escritorio Windows (1280×720 hasta 4K).
- **Implementación del editor no lineal SocialPro Cut / workspace `Preparar`:** se trata en su propia hoja de ruta (ADR 0005); aquí solo garantizamos compatibilidad de tokens y arquitectura de workspace.

---

## 3. Requisitos Funcionales

### Actores
- **Creador de contenido CS2 (usuario desktop):** importa demos o streams, elige jugadas/opciones, lanza capturas/renders en su PC, revisa resultados en el Visor y prepara la publicación.
- **Asistente IA local (`zv-mcp`):** dispara imports, crea jobs, lanza renders o corrige subtítulos en paralelo sobre el mismo orchestrator local; la UI debe reflejar el estado en vivo sin recargas manuales.

### Viajes Críticos de Usuario (v1)
1. **Primer arranque y salud de captura:** Como creador, al abrir SocialPro Studio quiero ver de inmediato qué puedo crear y si CS2/HLAE/FFmpeg están listos (o qué falta), sin quedar bloqueado por un tour largo.
2. **Entrada rápida y retomar trabajo en `Inicio`:** Como creador, quiero soltar una demo o pegar un enlace de stream/código Steam directo desde `Inicio`, ver trabajos en curso y retomar mis demos/streams o abrir mis vídeos recientes en 1 clic.
3. **Crear Short (o Lote de Auto-Shorts) desde demo:** Como creador, quiero pasar de demo (archivo, Steam o FACEIT) → jugador → selección de jugadas/estilo → captura/render con feedback claro y sin fricción.
4. **Crear Demo completa 16:9 (o serie BO3/BO5):** Como creador, quiero configurar POV, HUD, segunda cámara, intro/outro y voz del equipo de forma clara y sin sentir que estoy en una copia confusa de `Short`.
5. **Crear Shorts o Resumen desde un stream:** Como creador, quiero pegar un enlace de Twitch/YouTube/Kick o subir un MP4, revisar jugadas/picos de voz, ajustar momentos/subtítulos y exportar Short o Resumen.
6. **Revisar y publicar en `Mis vídeos`:** Como creador, quiero ver trabajos en curso y biblioteca final, revisar Shorts uno a uno en el **Visor** vertical y completar `Preparar publicación`.
7. **Fuentes y mantenimiento local:** Como creador, quiero descargar demos desde `Jugadores FACEIT`, liberar disco en `Almacenamiento` y configurar grabación, Steam, Voz del equipo y Asistentes en `Ajustes`.

---

## 4. Requisitos No Funcionales (NFRs), SLOs y Restricciones

| Dimensión | Objetivo (Día 1) | Objetivo (12 Meses) | Justificación / Notas |
| :--- | :--- | :--- | :--- |
| **Usuarios por instancia** | 1 usuario local | 1 usuario local | App desktop 100% local sobre loopback `127.0.0.1` |
| **Latencia de navegación UI** | p95 < 100 ms | p95 < 100 ms | Transiciones instantáneas entre rutas sin re-renders en cascada |
| **Latencia API loopback** | p95 < 50 ms | p95 < 50 ms | `web/app/api/*` → `zv-orchestrator` local |
| **Frescura de trabajos vivos** | ≤ 1–2 s en vista activa | ≤ 1–2 s (ideal push/SSE futuro) | Refleja cambios de renders locales y acciones de `zv-mcp` |
| **Memoria Next standalone** | ≤ 256 MB V8 heap | ≤ 256 MB V8 heap | Fijado por `NODE_OPTIONS` en `desktop/src/main.ts` |
| **Renderer Chromium (idle)** | < 150 MB RAM, < 1% CPU | < 150 MB RAM, < 1% CPU | No competir con CS2/OBS en el equipo del creador |
| **Modo captura CS2 activa** | 0 animaciones compositor, 0 `backdrop-blur` | 0 animaciones compositor, 0 `backdrop-blur` | Respetar `data-capture-active="true"` y `data-window-activity="inactive"` |
| **Viewports soportados** | 1280×720 → 2560×1440 / 4K | 1280×720 → 4K | Cero recortes en sidebar y cero scroll horizontal en 1280×720 |
| **Consistencia UI** | Lectura consistente de estado local (read-your-writes) | Igual | Toda mutación UI invalida inmediatamente la caché local relevante |
| **Seguridad local** | `apiFetch` + `local-request-guard` + capability cookie | Igual | Reglas de `.claude/rules/web-electron.md` innegociables |
| **Guardrails de repo** | `GLOSSARY.md`, ≤ 1.000 líneas/archivo, `oxlint`, sin comentarios nuevos | Igual | Cumplimiento estricto de `AGENTS.md` |

---

## 5. Planificación de Capacidad y Estimaciones

> Supuestos explícitos por instalación desktop de un creador activo de CS2.

- **Volumen de entidades locales (SQLite):** 10–300 demos/jobs (12 meses: hasta ~1.000), 50–1.000 vídeos finales (Shorts + Demos completas + Resúmenes), 5–100 proyectos de stream, 10–50 jugadores FACEIT seguidos.
- **Tráfico loopback (QPS):** ~0,5–2 req/s en uso interactivo normal; picos de ~5–10 req/s al abrir `Mis vídeos` o `Inicio` si hay cargas paralelas. Hoy los 12+ timers independientes multiplican tráfico innecesario en background; centralizarlos reduce el tráfico en reposo en > 70%.
- **Almacenamiento media en disco:** 50–500 GB de demos, capturas raw, renders y futuras capas ProRes 4444 (ADR 0005), servidos por HTTP Range local. La UI nunca debe precargar múltiples `<video>` simultáneos en listas grandes (usar posters/thumbnails y montar `<video>` solo bajo foco/Visor).
- **Memoria de caché en cliente:** < 10 MB para el catálogo completo de metadatos (jobs, vídeos, streams, estado de captura), 100% en memoria del renderer.
- **Cuello de botella dominante:** No es red ni DB, sino **GPU/compositor compartido con `cs2.exe`** durante capturas y **complejidad cognitiva/de mantenimiento** en `web/`.

---

## 6. Glosario de Dominio

> Alineado con `GLOSSARY.md` del repositorio (términos exactos mostrados en la UI en español).

- **SocialPro Studio:** La aplicación de escritorio Windows dedicada exclusivamente a la creación de contenido de CS2 (antes ClipHub Studio en su etapa mixta).
- **ClipMind:** La edición web (`cliphubstrats.rechedev.cloud`) dedicada al análisis táctico de equipos y demos; comparte repositorio `web/` pero distinta edición.
- **SocialPro Cut:** El editor no lineal derivado de FilmCraft incluido en el instalador (ADR 0005); Studio prepara el `Montaje` y Cut lo termina.
- **Short:** Vídeo vertical 9:16 creado desde una demo o desde los `Momentos` de un stream. Nunca es 16:9.
- **Lote:** Conjunto de Shorts generados por una pasada de Auto-Shorts sobre una misma demo.
- **Visor:** Pantalla de revisión que reproduce los Shorts terminados uno tras otro en formato teléfono para decidir publicar, cambiar o borrar.
- **Demo completa:** Vídeo horizontal 16:9 de la partida entera o resumen de kills de uno o varios jugadores.
- **Jugada / Pico de voz / Momento / Resumen (Streams):** `Jugada` es un candidato detectado en el stream (`Pico de voz` si nace por voz alzada); `Momento` es un tramo elegido por el usuario; `Resumen` es un 16:9 armado desde jugadas (no desde momentos).
- **Transcripción / Frase / Subtítulo / Corrección del asistente:** `Transcripción` es todo el texto hablado; `Frase` es la unidad corregible de un hablante; `Subtítulo` es cada bloque dibujado en vídeo; `Corrección del asistente` es una frase revisada por IA vía MCP tras acuerdo del usuario.

---

## 7. Arquitectura de Alto Nivel y Flujos de Datos

### Topología Frontend de SocialPro Studio (Desktop)

```mermaid
flowchart LR
    subgraph Desktop["Electron Shell (Windows)"]
        subgraph Next["Next.js Standalone (≤ 256 MB Heap)"]
            Proxy["web/proxy.ts + local-request-guard"]
            Routes["App Router (8 secciones desktop)"]
        end
        subgraph Renderer["Chromium Renderer (data-edition=desktop)"]
            Shell["DesktopShell (Sidebar + Topbar + Ctrl+K)"]
            Layouts["3 Arquetipos: Hub | WorkspaceSplit | SettingsShell"]
            DS["Capa DS unificada (web/components/ds/*)"]
            RQ["TanStack Query Cache + StudioActivityProvider"]
            Transport["apiFetch (único transporte)"]
        end
    end

    Orch["zv-orchestrator (Go, 127.0.0.1)"]
    SQLite[("SQLite + Media local")]
    MCP["zv-mcp (Asistente IA)"]
    Cut["SocialPro Cut (ADR 0005, futuro)"]

    Shell --> Layouts --> DS
    Layouts --> RQ --> Transport --> Proxy --> Orch
    Orch --> SQLite
    MCP --> Orch
    Orch -. "OTIO / control channel" .-> Cut
```

### Fronteras de Módulos y Aislamiento con ClipMind

- **Aislamiento de edición (`data-edition="desktop"` vs `data-edition="web"`):** `RootLayout` escribe `data-edition` en `<html>`. El nuevo `DESIGN.md` (tokens, superficies, tipografía y radios) aplica exclusivamente bajo `[data-edition="desktop"]`, dejando intacto el skin EDGE de ClipMind (`web`) durante toda la migración.
- **Capa unificada de primitivas (`web/components/ds/`):** Sustituye de forma incremental las 3 capas solapadas actuales (`components/ui/`, `components/records/`, `components/studio/`). Una regla de `oxlint` prohíbe que las rutas ya migradas de Studio importen desde `components/records/` o `components/studio/`.
- **Shell desktop único (`web/components/shell-desktop/`):**
  - **Sidebar (7 destinos, sin `Consejos` ni botones `DEMO`/`VOZ` duplicados):** `Inicio`, `Mis vídeos` | separador | `Demo completa`, `Short`, `Clips de stream` | separador | `Jugadores FACEIT` | pie: `Almacenamiento`, `Ajustes`, pill compacto de salud de captura.
  - **Topbar fijo (40 px, sin saltos entre rutas):** Toggle sidebar + breadcrumb limpio (sin slash naranja) a la izquierda; `Ctrl+K` (100% enfocado a creación: vídeos, demos, streams, jugadores FACEIT y acciones rápidas), monitor de trabajos siempre en la misma posición y botón `?` de ayuda contextual a la derecha. Sin selector de tema claro.
- **3 Arquetipos obligatorios de página:**
  1. `HubLayout` (`Inicio`, `Mis vídeos`, `Jugadores FACEIT`): cabecera uniforme + barra de filtros en 1 fila + rejilla/maestro-detalle media-first.
  2. `WorkspaceSplitLayout` (`Demo completa`, `Short`, `Clips de stream`, y futuro `Preparar`): stepper fino de 1 línea + 2 columnas (Stage de preview/medios a la izquierda + Inspector de opciones a la derecha con pie fijo para el CTA).
  3. `SettingsLayout` (`Ajustes`, `Almacenamiento`): sub-navegación vertical interna a la izquierda + panel limpio a la derecha (sin sección `ClipMind` ni `Apariencia`, unificando gestión de espacio y retención en `Almacenamiento`).
- **Contrato de media (`Visor` y rejillas):** Cero `<video>` en rejillas (solo posters/thumbnails `<img>` lazy); máximo estricto de **1 elemento `<video>` montado en el DOM** (en el Visor o en el Stage del editor activo). Slot reservado para la futura acción secundaria «Abrir montaje en SocialPro Cut».

### Flujos Críticos de Lectura y Escritura

#### Write Flow: Entrada universal desde `Inicio`
```mermaid
sequenceDiagram
    participant U as Creador
    participant H as Inicio (Drop/Paste)
    participant RQ as TanStack Query
    participant API as apiFetch -> /api/*
    participant O as zv-orchestrator

    U->>H: Suelta .dem/.zip o pega URL stream / código CSGO-
    alt URL Twitch/YouTube/Kick o .mp4
        H->>API: POST /api/streams
        API->>O: Crea proyecto stream
        O-->>API: 201 { jobId }
        API-->>RQ: Invalida ['streams'] + ['activity']
        H-->>U: Navega a /streams/{jobId}
    else Demo(s) CS2 (.dem/.zst/.zip/.rar)
        par Escaneo inmediato en paralelo
            H->>API: POST /api/demos/scan
            API->>O: Escanea roster/mapa
        and Elección de formato en 1 clic
            H-->>U: Selector inline: Short 9:16 | Demo completa 16:9
            U->>H: Elige formato
        end
        O-->>API: { jobId, status: scanned }
        API-->>RQ: Invalida ['demos'] + ['activity']
        H-->>U: Navega a /shorts?job={id} o /videos-largos?job={id} (Paso 2 · Jugador)
    end
```

#### Read Flow: `Inicio`, `Mis vídeos` y sincronización viva con `zv-mcp`
1. `Inicio` solicita en paralelo 3 queries cacheadas (`['activity']`, `['videos', 'recent']`, `['drafts', 'recent']`) + estado de captura desde `StudioActivityProvider`. Navegar de vuelta a `Inicio` o `Mis vídeos` pinta al instante desde caché (< 16 ms) y revalida en segundo plano si está vencido.
2. `StudioActivityProvider` mantiene un **único bucle coordinado** sobre `/api/demos/jobs`, `/api/streams` y `/api/capabilities` (preparado para cambiar a SSE sin tocar vistas):
   - Ventana activa sin captura CS2: refresco **1,5 s** si hay trabajos activos, **15 s** en reposo.
   - Durante `data-capture-active="true"`: refresco relajado **4 s** y cero re-renders innecesarios.
   - Con `data-window-activity="inactive"`: **polling pausado** (0 req/s) + revalidación inmediata al recuperar foco.
3. Cuando cambia un hash/revisión de job (incluyendo trabajos disparados por `zv-mcp`), `StudioActivityProvider` invalida solo las query keys afectadas (`['videos']`, `['demos', jobId]`, `['streams', jobId]`).

### Fronteras de Caché y Consistencia
- **Read-your-writes (fuerte en cliente):** Toda mutación iniciada en UI (`createShort`, `createFullDemo`, `deleteVideo`, `changeMusic`, `saveSettings`) ejecuta `invalidateQueries` (o actualización optimista controlada) inmediatamente al resolver.
- **Eventual controlada (≤ 1,5 s):** Progreso de escaneo, captura CS2, render FFmpeg, transcripción y cambios externos vía `zv-mcp`.
- **Estado de formulario / borrador:** Persiste por flujo en `sessionStorage` (Short) / `localStorage` (Demo completa), aislado del server-state de TanStack Query.

## 8. Sistema de Diseño (`DESIGN.md`), Modelo de Estado y Contratos de Componentes

### Identidad Visual: «Spatial Dark Studio»
- **Ubicación canónica:** `DESIGN.md` en la raíz del repositorio (enlazado en `AGENTS.md` y `.claude/rules/web-electron.md`), compartido como contrato de tokens para **SocialPro Studio** y **SocialPro Cut** (ADR 0005).
- **Referencias base (`VoltAgent/awesome-design-md`):** `x.ai` + `raycast` (chrome espacial oscuro y CTA blanco cristalino) + `runwayml` (protagonismo absoluto del media) + capas físicas Z tipo visionOS/Apple Pro Studio. Sustituye por completo al skin EDGE.
- **Principio rector:** *Chrome silencioso y nítido; Escenario espacial en eje Z.*

### Planos Z, Paleta y Tokens (`[data-edition="desktop"]`)

| Plano / Token | Valor | Uso |
| :--- | :--- | :--- |
| `Z0 · --sp-canvas` | `#07080a` | Fondo base del escenario |
| `Z1 · --sp-surface-shell` | `#0d0e11` | Sidebar y topbar fijos |
| `Z2 · --sp-surface-card` | `#131419` | Tarjetas, paneles, inspector |
| `Z3 · --sp-surface-elevated` | `#1b1d24` | Hover, popovers, `Ctrl+K`, Visor |
| `--sp-rim-light` | `inset 0 1px 0 rgba(255,255,255,0.10)` | Luz cenital especular en bordes superiores Z2/Z3 |
| `--sp-hairline` / `--sp-hairline-strong` | `rgba(255,255,255,0.08)` / `0.16` | Contención de 1px sin sombras pesadas |
| `--sp-ink-1` / `-2` / `-3` | `#f4f4f6` / `#a1a1aa` / `#71717a` | Jerarquía tipográfica de alto contraste |
| `--sp-cta-bg` / `--sp-cta-fg` | `#ffffff` / `#07080a` | CTA primario sólido de máxima claridad |
| `--sp-brand-pulse` | `#ff5a1f` | Pulso de marca (isotipo, progreso de render activo, `REC/Grabando`, foco espacial) |
| Semánticos sobrios | `success #34d399`, `warning #fbbf24`, `danger #f87171` | Estados de sistema, sin colores de formato en botones |
| Radios | `6px` (controles) · `10px` (cards/inputs) · `14px` (modales/paneles) | Consistencia geométrica total |

- **Ambient Stage Glow:** Halo atmosférico suave detrás del vídeo o mapa activo que toma el color dominante del contenido (nunca neón estático).
- **Guardrail GPU (`--shell-depth`):** Toda perspectiva 3D (`perspective`, `rotateX/Y`, `translateZ`), parallax y glow ambiental escala por `--shell-depth`. Cuando `data-capture-active="true"`, `data-window-activity="inactive"` o `prefers-reduced-motion: reduce`, `--shell-depth` pasa a `0` al instante → **0% gasto de GPU durante captura CS2**.

### Tipografía y Gramática de Controles
- **Familias:** `Inter` (`font-variant-numeric: tabular-nums`, features `cv02/ss03`) para toda la UI + `IBM Plex Mono` exclusivamente para tiempos, FPS, códigos `CSGO-`, atajos `Ctrl K` y pesos en GB.
- **Escala desktop:** H1 página `20–22px semibold (-0.02em)`, H2 sección `15–16px semibold`, Body `13–14px regular`, Meta `12px medium`.
- **Controles:** Sentence case obligatorio (`Crear Short`, nunca `CREAR SHORT`). Exactamente **4 variantes de `Button`**: `primary` (blanco sólido), `secondary` (`#1b1d24` + hairline), `ghost`, `destructive`.

### Los 3 «Momentos Signature» (Diferenciación Spatial 3D)
1. **Mesa de Montaje Espacial en `Inicio`:** 3 objetos físicos en perspectiva 3D interactiva (monitor cine 16:9, teléfono 9:16, consola de directo con onda) que reaccionan con inclinación y luz cenital al cursor. Al arrastrar un `.dem` o `.mp4` a la ventana, el fondo retrocede en Z y emergen dos portales magnéticos flotantes (`Short 9:16` / `Demo completa 16:9`) con escaneo en paralelo.
2. **Visor Espacial 3D en `Mis vídeos`:** Carrete de profundidad con el Short activo flotando en Z3 (con Ambient Stage Glow del propio vídeo) y los Shorts anterior/siguiente en perspectiva a los lados, manteniendo estrictamente **1 solo `<video>` montado en el centro** y posters en los laterales.
3. **Monitor Flotante en Vivo (`Demo completa` / `Short`):** Stage izquierdo en plano Z elevado que refleja al instante cambios de HUD, radar, subtítulos y tarjeta mientras el Inspector derecho ofrece controles táctiles de precisión con CTA fijo al pie.

### Catálogo Cerrado de Primitivas (`web/components/ds/`)
- **Estructura:** `DesktopShell`, `HubLayout`, `WorkspaceSplitLayout`, `SettingsLayout`, `PageHeader`, `SectionHeader`.
- **Controles:** `Button`, `Input`, `Select`, `Switch`, `Slider`, `UniversalDropBar`, `SegmentedControl`.
- **Media y estado:** `SurfaceCard`, `MediaCard`, `SpatialStageFrame`, `StatusPill`, `EmptyState`, `ProgressBar`.
- **Overlays:** `CommandPalette` (`Ctrl+K`), `Dialog`, `ConfirmDialog`, `Toast`.

### Modelo de Estado en Cliente (TanStack Query + Borradores)

| Tipo de estado | Almacenamiento | Claves / Reglas |
| :--- | :--- | :--- |
| **Server-state local** | `@tanstack/react-query` | `['capabilities']`, `['activity']`, `['demos', 'list' \| jobId]`, `['videos', 'list', filters]`, `['streams', 'list' \| jobId]`, `['faceit', 'followed' \| 'ranking', scope]`, `['storage']`, `['settings', section]` |
| **Actividad y polling vivo** | `StudioActivityProvider` | Bucle único coordinado; invalida keys al cambiar revisión de job o acciones `zv-mcp` |
| **Borradores de producción** | `sessionStorage` (Short) / `localStorage` (Demo completa) | Aislados del server-state; restaurables con acción clara «Empezar de cero» |
| **UI efímera** | Estado local React / URL search params | Filtros, modal activo, índice del Visor, foco de `Ctrl+K` |

## 9. Contratos de API, Integración con Electron y `zv-mcp`

- **Transporte único:** 100% vía `apiFetch` (`web/lib/api/edition-fetch.ts`); `oxlint` bloquea `fetch`/`XMLHttpRequest` directos. Sin cambios en los endpoints Go de `zv-orchestrator` en v1.
- **Seguridad local Electron:** Se mantienen intactos `web/proxy.ts`, `local-request-guard.ts` y la capability cookie HttpOnly inyectada por `desktop/src/boot-security.ts`.
- **Envelope de error normalizado:** Toda respuesta no-2xx o caída de conexión pasa por un adaptador único (`web/lib/studio-queries/error.ts` sobre `human-error.ts`) devolviendo `{ code, message, retryable, offline }`.
- **Concurrencia e idempotencia en UI:**
  - Lecturas: cancelación automática vía `AbortSignal` de TanStack Query al cambiar rápido de ruta/filtro.
  - Mutaciones (crear Short/Demo, importar stream, borrar, cambiar música, guardar ajustes): bloqueo anti-doble-clic (`isPending`), deshabilitación visible del CTA e invalidación determinista de query keys al resolver.
- **Puente con `zv-mcp` y SocialPro Cut:**
  - `zv-mcp` sigue operando directamente contra `zv-orchestrator`; el frontend detecta los cambios en ≤ 1,5 s vía `StudioActivityProvider` sin requerir recarga manual.
  - `WebMCPNavigation` y rutas canónicas (`/inicio`, `/videos-largos`, `/shorts`, `/streams`, `/mis-videos`, `/jugadores/faceit`, `/almacenamiento`, `/settings`) se mantienen estables para no romper `open_in_studio` ni deep links de asistentes.
  - `/ideas` (`Consejos`) se retira del sidebar desktop y redirige a `/inicio` (conservando compatibilidad si un enlace antiguo lo apunta).

## 10. Cuellos de Botella, Fiabilidad, Pre-Mortem y Operaciones

### Cuellos de Botella (2x–10x) y Mitigación
- **GPU / Compositor durante captura CS2 (principal saturación):** Efectos 3D continuos, `will-change` estático o vídeos ocultos restan FPS a `cs2.exe`/HLAE.
  - *Mitigación:* `--shell-depth: 0` automático bajo `data-capture-active="true"` y `data-window-activity="inactive"`; límite estricto de **1 `<video>`** montado en todo el DOM; prohibido `will-change` permanente y prohibido `backdrop-filter` en contenedores con scroll.
- **Rejillas grandes (`Mis vídeos` / `Jugadores FACEIT` con 500–1.000 elementos):** Saturación de nodos DOM y decodificación de imágenes.
  - *Mitigación:* Paginación o ventana virtual ligera al superar 60 elementos; posters siempre con `loading="lazy" decoding="async"`.
- **Tráfico redundante en reposo:** Eliminado al sustituir los 12+ timers independientes por un único `StudioActivityProvider` pausado en segundo plano.

### Matriz de Modos de Fallo y Degradación Elegante

| Escenario de fallo | Impacto | Detección | Mitigación y degradación |
| :--- | :--- | :--- | :--- |
| Caída o reinicio de `zv-orchestrator` | Las lecturas/mutaciones locales fallan | Error de red en `apiFetch` / `StudioActivityProvider` | Conservar último snapshot válido en caché de TanStack Query + banner discreto en topbar con `Reintentar`; nunca pantalla blanca |
| Timeout de APIs externas (Steam, FACEIT, Twitch/YouTube/Kick) | Bloqueo percibido al importar | Timeout explícito en cliente/servidor | Envelope humano `{ code, message, retryable, offline }` con acción clara y enlace alternativo (ej. soltar `.dem` o `.mp4` local) |
| Captura CS2 activa saturando GPU | Caída de FPS en partida grabada | Atributo `data-capture-active="true"` | `--shell-depth: 0` instantáneo (apaga 3D/glow/parallax), cadencia de polling a 4 s |
| Borrador obsoleto tras borrar una demo | Error 404 al abrir flujo guardado | Reconciliación con `['demos', 'list']` | Limpieza automática de claves huérfanas en `sessionStorage`/`localStorage` y retorno limpio al paso 1 |

### Pre-Mortem Adversarial (6 Meses Después)
1. **«Frankenstein eterno» (migración a medias):** Publicar a usuarios solo `Inicio` + `Short` rediseñados mientras `Clips de stream`, `Jugadores FACEIT`, `Almacenamiento` y `Ajustes` siguen en skin EDGE.
   - *Guardrail:* Cerrar las 8 secciones desktop + `DesktopShell` antes de lanzar a usuarios, bloqueando con `oxlint` nuevos imports de `components/records/` y `components/studio/` desde rutas desktop.
2. **Deriva visual causada por agentes IA o conflictos con artefactos de diseño previos:** Que futuros cambios inventen colores/cabeceras nuevas o sigan especificaciones antiguas.
   - *Guardrail:* Un **único `DESIGN.md` canónico** en la raíz (enlazado en `AGENTS.md`) con sección explícita de Prohibiciones; **eliminar artefactos de diseño en conflicto u obsoletos** (en `main` hoy no hay otro `DESIGN.md`, pero existe el directorio legado `web/.design-sync/` con 60+ previews muertas que se elimina en el Slice 1); check automatizado contra colores hex hardcodeados en `web/components/ds/` + validación visual en `verify-in-studio` a 1280×720 y 1440×900.
3. **Regresión silenciosa en ClipMind (edición web) o en `zv-mcp`:** Romper `NEXT_PUBLIC_CLIPHUB_EDITION=web` o los deep links de `open_in_studio`.
   - *Guardrail:* Cada PR valida ambos builds (`desktop` y `web`), `pnpm run check` y `TestEveryRouteHasAnMCPTool` / `TestEveryLibraryRouteHasAnEdition`.

### Seguridad, Observabilidad y Rollout Seguro
- **Seguridad:** `web/proxy.ts`, `local-request-guard.ts`, capability cookie HttpOnly y redacción `<user>`/`%APPDATA%` permanecen intactos.
- **Observabilidad local:** Registrar errores agrupados de `apiFetch` y métricas de montaje de `Inicio` a través del `diagnostic-log-client` existente (con consentimiento); comprobar en `verify-in-studio` consumo en reposo y bajo `capture-active`.
- **Rollout:** Cortes verticales pequeños y verificables sobre `main` (o rama de integración corta para publicar el cambio visual completo en una única versión mayor de SocialPro Studio), desplegando ClipMind desde el mismo commit de release.

## 11. ADRs y Trade-offs

### ADR-001 (Candidato confirmado en Stage 0/1): Separación estricta de producto en `web/` (SocialPro Studio = Crear; ClipMind = Analizar)
- **Contexto:** Mezclar creación de vídeo y análisis táctico en el escritorio saturaba la navegación y diluía el propósito de la app. En `main` ya se ocultó Analizar del sidebar desktop y se renombró a SocialPro Studio.
- **Opciones consideradas:** (A) Separación estricta por edición dentro de `web/lib/edition-routes.ts` sin tocar ClipMind ni Go; (B) Dividir `web/` en dos paquetes separados.
- **Decisión:** Opción A — `web/` sigue siendo un único proyecto Next.js, con shell y rutas de escritorio enfocadas 100% en creación de contenido, sin `Consejos` y sin modo claro.
- **Trade-offs aceptados:** Conviven dos temas/ediciones en el mismo repositorio `web/` hasta que ClipMind adopte el nuevo sistema; exige disciplina en los límites de importación para que tokens y primitivas del nuevo `DESIGN.md` no contaminen ClipMind por accidente.

### ADR-002 (Confirmado en Stage 2): Aislamiento de diseño por `data-edition="desktop"` y frontera `components/ds/`
- **Contexto:** `web/` sirve a SocialPro Studio (desktop) y ClipMind (web). Reescribir `globals.css` y `components/ui/*` en sitio pondría en riesgo las 50+ pantallas de ClipMind (fuera de alcance v1).
- **Opciones consideradas:** (A) Tokens nuevos bajo `[data-edition="desktop"]` + capa unificada `components/ds/` con regla `oxlint` anti-import legacy; (B) Reescribir tokens globales para ambas ediciones a la vez.
- **Decisión:** Opción A.
- **Trade-offs aceptados:** Dos conjuntos de tokens CSS conviven temporalmente en `web/` hasta que ClipMind migre al nuevo sistema.

### ADR-003 (Confirmado en Stage 2): `@tanstack/react-query` + `StudioActivityProvider` único como capa de datos en cliente
- **Contexto:** Hoy existen 12+ `setInterval`/`startPollLoop` desconectados y 356 `useEffect` sin caché entre rutas, generando tráfico redundante y estados desfasados entre topbar, `Inicio` y editores.
- **Opciones consideradas:** (A) `@tanstack/react-query` sobre `apiFetch` + `StudioActivityProvider` único consciente de `window-activity` y `capture-active`; (B) Hooks manuales sobre `useSyncExternalStore`.
- **Decisión:** Opción A.
- **Trade-offs aceptados:** Añade ~13 KB gzip de dependencia en cliente a cambio de eliminar una clase entera de bugs de caché, polling y sincronización con `zv-mcp`.

### ADR-004 (Confirmado en Stage 3): Identidad «Spatial Dark Studio» con CSS 3D gobernado por `--shell-depth` (sin WebGL)
- **Contexto:** Un diseño plano corporativo resulta genérico para un estudio creativo de vídeo CS2, pero una escena WebGL/Three.js en Chromium competiría por VRAM/GPU con `cs2.exe`, HLAE y FFmpeg.
- **Opciones consideradas:** (A) Spatial CSS 3D (capas Z especulares, perspectiva interactiva en los 3 Momentos Signature, Ambient Stage Glow) multiplicado por `--shell-depth` con degradación instantánea a `0` en captura; (B) Motor WebGL/Three.js de fondo.
- **Decisión:** Opción A — impacto futurista y diferenciación visual real con **0 KB de dependencias WebGL** y **0% gasto de GPU bajo `data-capture-active="true"`**.
- **Trade-offs aceptados:** No hay modelos 3D poligonales arbitrarios en tiempo real (los objetos 3D son composiciones CSS/SVG/media en perspectiva), pero ganamos fiabilidad total en GPUs diversas de Windows, arranque instantáneo y coherencia directa con SocialPro Cut.

## 12. Extensiones Futuras y Disparadores de Evolución (Diferidas Deliberadamente)

| Capacidad / Optimización diferida | Por qué se difiere en v1 | Métrica o hito disparador |
| :--- | :--- | :--- |
| **SSE (`/api/events`) en `zv-orchestrator`** | Evita cambios Go en esta fase; `StudioActivityProvider` ya cumple ≤ 1,5 s y abstrae el transporte | Necesidad de progreso < 200 ms o eventos push desde **SocialPro Cut** (ADR 0005) |
| **Virtualización (`@tanstack/react-virtual`)** | Paginación/lazy posters cubren sobradamente 50–300 vídeos en v1 | Usuarios con > 250 vídeos en `Mis vídeos` y render inicial > 100 ms |
| **Migrar ClipMind (`data-edition="web"`) al nuevo `DESIGN.md`** | Fuera de alcance v1; evita multiplicar superficie de pruebas y regresiones | Release estable de SocialPro Studio con las 8 secciones migradas |
| **Modo claro o densidad compacta** | Duplica tokens/contrastes y perjudica la percepción de vídeo/thumbnails | Demanda explícita recurrente de usuarios desktop |
| **Workspace unificado `Preparar` + puente SocialPro Cut** | Sigue el roadmap propio de ADR 0005 (`docs/shaping/socialpro-cut-short.md`) | `socialpro-cut` v0.21.0-spc alcanza paridad de montaje 9:16 |

---

## 13. Spikes Técnicos (Validar Antes de Migrar en Masa)

| Spike / Supuesto a probar | Radio de impacto si falla | Timebox | Criterio de éxito |
| :--- | :--- | :--- | :--- |
| **Spike 1: Nitidez DPI Windows + GPU en Spatial CSS 3D** | Medio — si el texto queda borroso en DPI 125%/150% o la GPU no baja a 0% en captura, habría que rediseñar el marco 3D | 0,5 días | Maqueta mínima de `Inicio` + `Visor` en Electron Windows (DPI 125%/150%) con texto 100% nítido (fuera de nodos rotados en 3D) y consumo GPU ~0% al activar `data-capture-active="true"` (`--shell-depth: 0`) |
| **Spike 2: Coexistencia dual `desktop` vs `web` (`data-edition` + TanStack Query)** | Alto — cualquier fuga de CSS o exceso de memoria rompe ClipMind o el límite de 256 MB heap | 0,5 días | Ambos builds (`desktop` y `NEXT_PUBLIC_CLIPHUB_EDITION=web`) en verde, ClipMind sin cambios visuales y Next standalone holgado bajo 256 MB heap |

---

## 14. Roadmap — Cortes Verticales y Handoff (`/grill-me`)

> Cada corte entrega valor end-to-end verificable y se puede pasar directamente a `/grill-me` → spec → implementación (en una rama base actualizada a `main`).

1. **Slice 1 — Fundación `DESIGN.md`, Limpieza de Conflictos y `DesktopShell` (Walking Skeleton)**
   - **Alcance:** Crear `DESIGN.md` canónico en la raíz (referenciado en `AGENTS.md` y `.claude/rules/web-electron.md`); eliminar `web/.design-sync/` (obsoleto) y cualquier artefacto de diseño en conflicto; introducir tokens `[data-edition="desktop"]` (`Inter` + `IBM Plex Mono`, planos Z, `--shell-depth`); crear primitivas base en `web/components/ds/`; implementar `DesktopShell` (sidebar sin `Consejos` ni `DEMO`/`VOZ`, topbar fijo sin luna ni slash naranja, `Ctrl+K` reescrito 100% para creación); añadir regla `oxlint` que prohíba importar `components/records/` y `components/studio/` en rutas migradas.
   - **Costuras y estrategia de test:** `web/lib/nav-groups.ts`, `web/lib/edition-routes.ts`, `web/components/ds/*`, `web/components/shell-desktop/*`. Tests unitarios de navegación/edición + `pnpm run check` + builds duales (`desktop` y `web`) + captura visual en `verify-in-studio` (1280×720 y 1440×900).
   - **Definición de Done:** `DESIGN.md` activo en raíz, `web/.design-sync/` borrado, nuevo Shell visible sin saltos de topbar y ClipMind intacto.

2. **Slice 2 — Capa de Datos Viva (`@tanstack/react-query` + `StudioActivityProvider`)**
   - **Alcance:** Envolver la edición desktop en `QueryClientProvider` + `StudioActivityProvider` único (cadencia 1,5 s activo / 15 s reposo / 4 s en captura / pausado en `inactive`), normalizar errores sobre `apiFetch` (`web/lib/studio-queries/error.ts`), y conectar el monitor de trabajos del topbar y el pill de estado de captura del pie.
   - **Costuras y estrategia de test:** `web/lib/studio-queries/*`, `StudioActivityProvider`. Tests unitarios con fake orchestrator verificando pausa en `inactive`, relajación en `capture-active`, invalidación read-your-writes y detección de cambios externos de `zv-mcp`.
   - **Definición de Done:** Topbar y estado de captura alimentados por un solo bucle coordinado sin timers duplicados.

3. **Slice 3 — Nuevo `Inicio` (Mesa de Montaje Espacial 3D + Entrada Universal)**
   - **Alcance:** Implementar los 3 objetos 3D interactivos (monitor 16:9, teléfono 9:16, consola de directo), dropzone universal con portales magnéticos flotantes (`Short 9:16` vs `Demo completa 16:9`) y escaneo paralelo en `/api/demos/scan`, banda condicional «En curso», banda «Recientes» (vídeos + borradores) y estado día 1 guiado; retirar `/ideas` con redirect a `/inicio`.
   - **Costuras y estrategia de test:** Detector de entrada universal (`.dem/.zip/.rar`, URL Twitch/YouTube/Kick, `.mp4`, `CSGO-`), queries de `Inicio`, y verificación manual en `verify-in-studio` (vacío, drag-over, con datos, `--shell-depth: 0`).
   - **Definición de Done:** Un usuario nuevo entiende Studio en < 3 s y puede lanzar cualquier formato o retomar trabajo directo desde `Inicio`.

4. **Slice 4 — `Mis vídeos`, Visor Espacial 3D y `Preparar publicación`**
   - **Alcance:** Migrar `Mis vídeos` a `HubLayout` + `MediaCard` (0 `<video>` en rejilla, posters lazy); implementar el **Visor Espacial 3D** (carrete de profundidad Z3 con 1 solo `<video>` activo en el centro y Ambient Stage Glow); absorber los consejos útiles dentro de `Preparar publicación` con el nuevo sistema visual; reservar slot de acción secundaria para SocialPro Cut.
   - **Costuras y estrategia de test:** Tests de contrato del Visor (invariante de 1 `<video>`, navegación teclado/rueda, acciones de música/borrar con invalidación) + `verify-in-studio`.
   - **Definición de Done:** Revisión de Shorts fluida, diferenciada y sin fuga de memoria/decodificadores.

5. **Slice 5 — Workspaces de Producción (`Short`, `Demo completa` y `Clips de stream`)**
   - **Alcance:** Migrar los 3 flujos a `WorkspaceSplitLayout` (stepper fino + Monitor Flotante en Vivo a la izquierda + Inspector táctil con CTA fijo abajo), diferenciando visualmente `Short` vs `Demo completa` desde el paso 1, unificando `Clips de stream` al mismo lenguaje visual, quitando el salto a `/replay` en segunda cámara y reconciliando borradores huérfanos.
   - **Costuras y estrategia de test:** Tests de borradores/estado de los 3 flujos + `pnpm run check` + recorridos completos en `verify-in-studio`.
   - **Definición de Done:** Los 3 flujos comparten una sola gramática de estudio de vídeo, sin pantallas clonadas ni estilos mezclados.

6. **Slice 6 — `Jugadores FACEIT`, `Almacenamiento` y `Ajustes` + Cierre de Release**
   - **Alcance:** Migrar `Jugadores FACEIT` a `HubLayout` maestro-detalle (corrigiendo banderas sin renderizar y eliminando el banner fijo intrusivo); migrar `Almacenamiento` y `Ajustes` a `SettingsLayout` (sub-navegación vertical, retirando `ClipMind` y `Apariencia` en desktop y unificando gestión de espacio/retención); limpiar componentes legacy huérfanos en Studio.
   - **Costuras y estrategia de test:** Full suite Go (`go test -timeout 30m ./...`), `pnpm run check`, ambos builds (`desktop` + `web`), `TestEveryRouteHasAnMCPTool`, `TestEveryLibraryRouteHasAnEdition`, verificación visual de las 8 pantallas en `verify-in-studio` (1280×720 y 1440×900) y pre-PR adversarial review.
   - **Definición de Done:** Las 8 secciones desktop viven al 100% bajo **Spatial Dark Studio**, ClipMind sigue verde y el release está listo para desplegarse junto.
