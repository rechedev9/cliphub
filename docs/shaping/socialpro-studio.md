# SocialPro Studio: documento de shaping

> Desde el 2026-12-21 la marca visible es **Fragor Studio**. Este documento conserva el nombre que tenía al escribirse. ADR-001 sigue en vigor: cambia la marca visible, no los identificadores, y el esquema `socialpro://` tampoco cambia porque Widepeek lo usa.

| Campo | Valor |
| :--- | :--- |
| **Estado** | `Shaped / Ready for Slicing` |
| **Fecha** | 2026-12-04 |
| **Nivel y apetito** | Nivel 1: reestructuración de producto, no de escala |
| **Equipo y presupuesto de operación** | El equipo actual de ClipHub; sin infraestructura nueva |
| **Stack** | El actual: Electron (`desktop/`), Next.js (`web/`), Go (`cmd/`, `internal/`) |

---

## 1. Resumen y problema

- **Problema:** SocialPro (proyectozack) absorbe la app de escritorio como producto propio. La app pasa a llamarse SocialPro Studio y se centra en crear contenido; el análisis vive en la web (ClipHub Strats).
- **Solución:** un cambio solo de frontend. El sidebar de desktop deja visibles la creación de contenido y Jugadores FACEIT; el resto se oculta sin tocar rutas, APIs, orquestador, MCP ni infraestructura. Después, la marca visible cambia a SocialPro Studio sin tocar identificadores internos.
- **Prioridades:** (1) cero cambios de backend e infraestructura; (2) ningún usuario actual pierde su perfil, su biblioteca ni el auto-update; (3) cambios reversibles para poder iterar.
- **Seams de riesgo:**
  1. *Ocultar no es lo mismo que no estar disponible*: hoy el sidebar filtra con `isPathAvailable` (`web/lib/edition-routes.ts`), que también bloquea rutas y APIs. Ocultar en desktop necesita su propio concepto de "visible en el sidebar".
  2. *El renombre se cuela en identificadores* (appId, `%APPDATA%\cliphub-studio`, `zv-*.exe`, nombre del servidor MCP) y rompe perfiles o actualizaciones.
  3. *Páginas huérfanas*: las secciones ocultas siguen alcanzables por enlaces internos y el usuario se pierde en ellas.

---

## 2. Alcance y no-objetivos

### En alcance (v1)
- **Paso 1, sidebar:** en desktop el sidebar muestra el grupo Crear (Demo completa, Short, Clips de stream, Mis vídeos, Consejos) y Jugadores FACEIT. El pie conserva Demo, Voz, Almacenamiento, Ajustes y la pastilla de captura.
- La Guía de desktop (`web/lib/app-tour.ts`) muestra solo los pasos de las secciones visibles.
- **Paso 2, marca visible:** SocialPro Studio en la UI de desktop (wordmark, títulos, textos de error), ventana, instalador y accesos directos, pantalla de carga, textos del MCP (`serverInstructions`, `docs/studio-mcp.md`) y la landing `cliphub.rechedev.cloud` (sin cambiar el dominio).

### Fuera de alcance
- Cualquier cambio de backend, orquestador, APIs, store o infraestructura. Las secciones ocultas siguen funcionando por debajo.
- El MCP: conserva todas sus herramientas, también las de análisis.
- ClipHub Strats: mantiene nombre, dominio, VPS y sidebar.
- Logo y paleta de SocialPro: hasta que entregue sus assets; el nombre sale antes.
- Identificadores internos (appId, carpeta de `%APPDATA%`, `zv-*.exe`, nombre del servidor MCP, repo): migración futura con su propio plan (candidata a ADR).
- El plugin de TeamSpeak: no se renombra; pierde sentido en esta parte de la app.
- Quitar las rutas de análisis de la edición desktop (`edition-routes.ts`): paso posterior, tras revisar qué flujos de Crear dependen de ellas.

---

## 3. Requisitos funcionales

### Actores
- **Creador de contenido:** usa SocialPro Studio en su PC para producir vídeos de CS2.
- **Asistente (MCP):** maneja Studio por `zv-mcp`; no cambia.
- **Analista:** usa ClipHub Strats en la web; no cambia.

### Recorridos que conserva desktop
1. **Demo completa:** importar una demo y producir una Demo completa.
2. **Short y Auto-Shorts:** producir Shorts de una demo.
3. **Clips de stream:** importar un stream y producir Shorts o un Resumen.
4. **Revisión:** revisar en Mis vídeos y el Visor.
5. **Consejos:** ideas de contenido.
6. **Jugadores FACEIT:** buscar un jugador, ver su ranking y crear contenido de él.
7. **Soporte:** Ajustes, Almacenamiento, importar Demo y Voz (la voz del equipo alimenta el audio y los subtítulos de Demo completa y Short).

---

## 4. Requisitos no funcionales

| Dimensión | Objetivo | Notas |
| :--- | :--- | :--- |
| **Backend e infraestructura** | Sin cambios | Solo cambia `web/` (edición desktop), textos de `desktop/`, `cmd/zv-mcp` (textos) y `landing/` |
| **Compatibilidad** | Perfiles, biblioteca y auto-update de usuarios actuales intactos | Por eso no se tocan identificadores internos |
| **Reversibilidad** | Volver a mostrar una sección es un cambio de una línea | |
| **Paridad de ediciones** | Studio y ClipHub Strats siguen saliendo del mismo commit | Regla de `.claude/rules/clipmind.md` |
| **Verificación** | Puerta `pnpm run check`; revisión a mano en un perfil desechable de Studio | Skill verify-in-studio |

Usuarios, QPS, latencia, almacenamiento y coste: no aplican; el cambio no altera carga ni datos.

---

## 5. Capacidad

No aplica: el cambio es de navegación y marca, sin tráfico, datos ni coste nuevos.

---

## 6. Glosario

- **SocialPro Studio:** el nuevo nombre visible de la app de escritorio (antes ClipHub Studio). Se escribe en dos palabras.
- **ClipHub Strats:** la web de análisis (edición web, antes también llamada ClipMind). Mantiene su nombre.
- **Sección oculta:** una sección que el sidebar de desktop no muestra pero cuya ruta, API y herramienta MCP siguen funcionando.
- **Sección no disponible:** una ruta que una edición bloquea (`isPathAvailable`); hoy solo para las páginas de cuenta en desktop y las de Studio en web. Ocultar no la vuelve no disponible.
- **Jugadores FACEIT:** la sección `/jugadores/faceit`, con su ranking.
- **Marca visible:** el nombre que ve el usuario. Lo opuesto son los identificadores internos (appId, carpeta de perfil, exe, nombre del servidor MCP).

---

## 7. Arquitectura y flujos

Cambio solo de navegación en `web/`. El sidebar y la Guía pasan por un filtro más en desktop; rutas, APIs, orquestador y MCP no cambian.

```mermaid
flowchart LR
  NAV["NAV_SECTIONS / SIDEBAR_GROUPS"] --> F1["isPathAvailable(edition)"]
  F1 --> F2{"¿edition = desktop?"}
  F2 -- sí --> AL["Lista de permitidas: Crear + jugadores-faceit"]
  F2 -- no --> OUT
  AL --> OUT["Sidebar y Guía"]
  ER["edition-routes.ts, APIs, orquestador, MCP"] -. sin cambios .- F1
```

### Componentes
- **Lista de permitidas de desktop** (`web/lib/nav-groups.ts`): ids de entrada que muestra el sidebar de desktop. Lo que no está, se oculta. `sidebarGroupsFor('desktop')` la aplica además de `isPathAvailable`.
- **Sidebar de desktop:** grupos `/ CREAR` (Demo completa, Short, Clips de stream, Mis vídeos, Consejos) y `/ JUGADORES` (Jugadores FACEIT). El pie no cambia.
- **Guía** (`web/lib/app-tour.ts`): se filtra con la misma lista.
- **Páginas ocultas:** siguen abriendo por URL y por enlace interno; el sidebar no marca entrada activa en ellas.
- **Nombre del producto:** una constante por paquete (`web`, `desktop`, `cmd/zv-mcp`, `landing`) y un test que falla si "ClipHub Studio" vuelve a la UI de desktop.

### Inventario de enlaces de páginas que se quedan hacia ocultas
- No hay rutas literales; van por helpers, p. ej. `replayHref` en `web/components/players/player-roles.tsx` (Jugadores FACEIT → Replay 2D). Se revisan en el paso que quite rutas de desktop.

---

## 8. Datos, almacenamiento y concurrencia

No aplica: sin entidades, tablas ni migraciones nuevas.

## 9. Contratos de API y eventos

No aplica: ninguna ruta, API ni herramienta MCP cambia. Solo cambian textos del MCP.

---

## 10. Fiabilidad, pre-mortem y despliegue

### Hallazgo que fija el diseño
`productName` (`desktop/package.json`) no es solo marca: Electron forma `userData` con `app.getName()` y `desktop/src/user-data-lock.ts` arma la carpeta canónica del perfil con `appData/app.getName()`. Cambiarlo deja al usuario actual con un perfil vacío (biblioteca, ajustes, sesión MCP) y cambia el exe y quizá la carpeta de instalación.

### Fallos y mitigación

| Fallo | Impacto | Detección | Mitigación |
| :--- | :--- | :--- | :--- |
| Alguien cambia `productName`, `appId` o el `Name` del servidor MCP al "limpiar" ClipHub | Perfil vacío, auto-update roto, clientes MCP sin servidor | Test que fija los tres identificadores con su motivo | ADR-001; el test falla antes del commit |
| "ClipHub Studio" vuelve a la UI visible | Marca mezclada | Test sobre la UI de desktop | Constante de nombre por paquete |
| Accesos directos viejos tras actualizar (cambia `shortcutName`) | Dos accesos directos o uno con el nombre viejo | Prueba opcional de actualización local | Spike S1 |
| Página oculta alcanzada por enlace interno | El usuario queda fuera del sidebar | Revisión a mano | Aceptado en v1; inventario en la sección 7 |

### Pre-mortem (6 meses)
1. **Un renombre "completo" rompe perfiles.** Guardarraíl: ADR-001 y el test de identificadores.
2. **Las secciones ocultas se pudren sin que nadie las use en desktop** pero el MCP sigue exponiéndolas. Guardarraíl: el paso que las quite de desktop revisa también el MCP; mientras, siguen cubiertas por sus tests.
3. **Studio y ClipHub Strats se desalinean en textos.** Guardarraíl: salen del mismo commit, como ya exige `.claude/rules/clipmind.md`.

### Despliegue
- Dos PR: primero el sidebar (independiente y reversible), luego la marca.
- Sale en una release normal. La [prueba opcional de actualización local](../../.claude/skills/verify-in-studio/SKILL.md#update-n-to-n1-through-a-local-feed) permite comprobar que se conserva el perfil.
- Tag y GitHub Release: "SocialPro Studio X.Y.Z". `artifactName` (`ClipHub.Studio.Setup…`) se queda: lo leen el feed y `landing/lib/site.ts`.
- Telemetría sin cambios. Vuelta atrás: revertir el commit; no hay datos que migrar.
- La landing se despliega en el VPS: pide aprobación del dueño antes.

---

## 11. ADRs

### ADR-001: SocialPro Studio cambia la marca visible, no los identificadores
- **Contexto:** SocialPro absorbe la app y la renombra. Los identificadores (`productName`, `appId`, carpeta de `%APPDATA%`, `zv-*.exe`, `Name` del servidor MCP) sostienen perfiles, auto-update y clientes MCP de usuarios actuales.
- **Opciones:**
  1. Solo marca visible: títulos, diálogos, `nsis.shortcutName`, `nsis.uninstallDisplayName`, pantalla de carga, textos del MCP, landing. Sin riesgo; el exe interno sigue llamándose "ClipHub Studio.exe".
  2. Cambiar `productName` y fijar `app.setName('ClipHub Studio')` en el arranque: cambia exe y carpeta de instalación; exige probar la actualización NSIS sobre una instalación existente.
  3. Migración completa de perfil e identificadores.
- **Decisión:** opción 1.
- **Sacrificio:** quedan nombres internos "ClipHub" (exe, carpeta de perfil, `appId`, nombre del servidor MCP) que un usuario avanzado puede ver.

---

## 12. Evolución diferida y disparadores

| Diferido | Por qué no en v1 | Disparador |
| :--- | :--- | :--- |
| Quitar de desktop las rutas de análisis (`edition-routes.ts`) | Los enlaces internos y el MCP aún llegan a ellas | 1 o 2 releases sin peticiones de volver a ver las secciones ocultas, con el inventario de enlaces revisado |
| Logo y paleta de SocialPro | No hay assets | SocialPro los entrega |
| Identificadores (opción 2 o 3 de ADR-001) | Riesgo para perfiles y auto-update | SocialPro exige quitar "ClipHub" de lo que ve un usuario avanzado, o el repo o el dominio pasan a SocialPro |
| Renombrar ClipHub Strats | Mantiene su marca por decisión | SocialPro decide su marca de analítica |

---

## 13. Spikes

| Spike | Impacto si falla | Plazo | Éxito |
| :--- | :--- | :--- | :--- |
| S1: actualizar con `nsis.shortcutName` nuevo | Acceso directo viejo o duplicado | 1 h, prueba opcional de actualización local (slice 2) | Tras actualizar desde N queda un único acceso directo "SocialPro Studio" que abre la app con el perfil intacto. Si no, borrar el viejo en `build/installer.nsh` |

---

## 14. Slices

1. **Slice 1: sidebar de desktop (PR 1)**
   - **Alcance:** lista de permitidas en `web/lib/nav-groups.ts`, grupos `/ CREAR` y `/ JUGADORES`, Guía (`web/lib/app-tour.ts`) filtrada con la misma lista.
   - **Seams y pruebas:** `sidebarGroupsFor` y la Guía, probados en `nav-groups.test.ts` y `app-tour.test.ts` para las dos ediciones. Revisión a mano en un perfil desechable de Studio con capturas.
   - **Hecho cuando:** desktop muestra solo Crear y Jugadores FACEIT; una página oculta sigue abriendo por URL; el sidebar de ClipHub Strats no cambia.
2. **Slice 2: marca visible y MCP (PR 2)**
   - **Alcance:** constante de nombre en `web`, `desktop` y `cmd/zv-mcp`; títulos y diálogos de `desktop/src`; `nsis.shortcutName` y `nsis.uninstallDisplayName`; `desktop/loading.html`; textos de descarga en ClipHub Strats (`/descargar`, sidebar web); `Title`, `serverInstructions` y errores del MCP; `docs/studio-mcp.md`.
   - **Seams y pruebas:** test de UI sin "ClipHub Studio"; test que fija `productName`, `appId` y el `Name` del servidor MCP; spike S1.
   - **Hecho cuando:** ningún texto visible de Studio dice "ClipHub Studio" y el perfil sobrevive a la actualización desde N.
3. **Slice 3: landing y release (PR 3)**
   - **Alcance:** textos de `landing/` (sin cambiar el dominio) y título del tag y de la GitHub Release.
   - **Seams y pruebas:** `landing/test/page.test.ts`.
   - **Hecho cuando:** la landing desplegada dice SocialPro Studio. El despliegue al VPS pide aprobación del dueño.
