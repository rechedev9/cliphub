---
paths:
  - "web/**"
  - "landing/**"
  - "desktop/src/main.ts"
  - "desktop/src/boot-security.ts"
---

# Web inside Electron

`web/` is the UI of both editions. The desktop edition runs only in the Chromium that Electron bundles (`electron` in `desktop/package.json`), so it can use any web platform feature that Chromium ships. Its visual system, Z-plane tokens, `--shell-depth` GPU guardrails, and closed DS catalog are defined in [DESIGN.md](../../DESIGN.md). The web edition (ClipMind) runs in the user's own browser: a feature it renders follows the Landing rule below. [ClipMind and the VPS](clipmind.md).

## Local API

In the desktop edition `web/app/api/*` proxies to the orchestrator. `web/proxy.ts` and `web/lib/api/local-request-guard.ts` reject a cross-origin request and a DNS-rebound host. Mutations also need the per-launch HttpOnly capability cookie that the desktop process seeds (`installProxyCapabilityCookie` in `desktop/src/boot-security.ts`).

Do not loosen the guard or the cookie to make a test or the browser pane work. Drive state changes through `bin\zv-mcp.exe`, as in [Verify in Studio](../skills/verify-in-studio/SKILL.md). Tests: `web/lib/api/local-request-guard.test.ts`, `desktop/src/boot-security.test.ts`.

## Desktop state and DS guardrail

- `StudioActivityProvider` (`web/components/providers/studio-activity-provider.tsx`) and `web/lib/studio-query/` act as the single adaptive scheduler and query cache in the desktop edition: initial activity and readiness queries stay gated until post-hydration, and active polling slows during capture (`STUDIO_POLL_INTERVALS.captureActiveMs`) and stops when the window is inactive or hidden (`resolveActivityPollInterval`).
- `web/.oxlintrc.json` enforces `no-restricted-imports` so Spatial Dark Studio primitives (`web/components/ds/**`, `web/components/shell-desktop/**`) and migrated desktop routes never import legacy `components/records`, `components/studio`, or `components/ui`.

## Data folder

`ZV_DATA_DIR` is always `<userData>/data`. Ajustes, Carpeta de datos, moves the library by turning that path into a junction to the chosen folder (`desktop/src/data-folder.ts`), so stored absolute paths keep working: never hand a process the junction's target as its data folder. `filepath.WalkDir` does not walk into a junction, so a walk that starts at the data root reads through it (`storage.FollowLink`, or `os.DirFS` as the start sweep does). On Windows `filepath.EvalSymlinks` fails on any path behind a junction: use `pathguard.Resolve` for a path that can be in the data folder. Tests: `desktop/src/data-folder.test.ts`, `TestStorageListsStudioFilesOfALinkedDataFolder`, `TestDataTempDirSweepsADataFolderThatIsALink`, `TestValidateRecordingAttemptAcceptsAnOutputBehindALinkedDataFolder`.

User data is at stake there: a folder is checked before the old link goes, and the original copy is deleted only while the library it was copied to is in use, its database first, so half a copy is never offered as a library. A copy removes from its target only names it recorded in the target's marker, and refuses a target with other files. The new folder is always created by Studio and closed to other Windows accounts (`desktop/src/data-folder-access.ts`): never change the access of a folder the user chose, and reuse a partial copy only if its identity matches the one recorded in the profile. A move leaves out `cliphub-tmp`, and the deletion takes it whole, only while Studio owns it by the test of `claimTempDir` (`cmd/zv-orchestrator/temp_files.go`); otherwise it holds the user's files and moves like any folder. Never delete a tree there with `fs.rmSync` and `recursive`: in the Node of Electron it follows a junction and deletes what it points to. Use `removeTree`; `desktop/src/data-folder-runtime.test.ts` runs the data folder tests on that Node. A move copies the data folder from under Studio, so work that runs outside the job queue counts itself in `httpapi.Activity` (`TestStreamScanAndSummaryCountAsBusyWhileTheyRun`, `TestDemoVoiceAndTranscriptionCountAsBusyWhileTheyRun`), and a route that writes files uses `Activity.track`.

## Landing

`landing/` is a public site, separate from the installed app. Baseline Widely available features need no fallback. A newer feature needs feature detection and a fallback of at most 20 lines, with no new dependency.

## WebMCP preview

`web/lib/webmcp.ts` registers a few page tools only with `NEXT_PUBLIC_WEBMCP_PREVIEW=1`, on loopback, in a Chromium that exposes `document.modelContext`. It has no polyfill and offers no create, delete or render tool.

## React attributes

Type a newly shipped HTML attribute by augmenting React's attribute types in a `.d.ts`. This replaces the `as any` spread that the `modern-web-guidance` skill suggests.
