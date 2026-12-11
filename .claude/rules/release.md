---
paths:
  - ".github/workflows/**"
  - "desktop/src/hlae-tool.json"
  - "desktop/scripts/check-hlae-latest.mjs"
  - "desktop/package.json"
  - "landing/lib/site.ts"
  - "data/music/catalog.json"
  - "desktop/scripts/seed-bundled-music.mjs"
---

# Release

This file holds the bar a branch clears and the release steps. The checklist that runs the bar and stops at a dry run is [Release check](../skills/release-check/SKILL.md).

## What has to be green before a tag

- The checks for what you touched: [Build and check](../../AGENTS.md#build-and-check).
- The full Go suite, locally: `go test ./... -count=1 -timeout 30m`. The release workflow runs Go with `-short`, which skips the slow FFmpeg renders and `TestNoDeadCode`.
- The pin is the latest official HLAE, proved with a real capture when the pin moves. [HLAE pin and capture](capture-hlae.md).
- A dry run of the release workflow from `main`.
- The published Studio N updates to the candidate N+1 through the local update feed (`CLIPHUB_UPDATE_FEED`), once with no running work and once with a render running, where Reiniciar refuses with a visible message until the render ends. The owner clicks; the installed version and `studio.log` are the evidence. Step 5 of [Release check](../skills/release-check/SKILL.md) holds the recipe and the checklist.

## Steps

1. Bump the version in `desktop/package.json` and in `landing/lib/site.ts` (`DOWNLOAD_URL`, `RELEASE_VERSION`, `INSTALLER_SIZE`). `desktop/scripts/landing-version.test.mjs` fails when the two disagree.
2. Commit `chore(release): prepare Studio X.Y.Z` on `main` and push it.
3. Push an annotated tag `vX.Y.Z` ("SocialPro Studio X.Y.Z"). The workflow builds the installer and publishes the GitHub Release as `latest`, which the in-app updater reads.
4. Once the Store identity is set ([Microsoft Store package](#microsoft-store-package)), build the Store package from the same tagged commit with `pnpm --dir desktop run dist:store` and upload it in Partner Center.
5. Once the release is published, deploy ClipMind and the landing from the same commit: [ClipMind and the VPS](clipmind.md). Until then web users run older code than Studio, and the sync contract can refuse Studio.

## Microsoft Store package

`pnpm --dir desktop run dist:store` builds an unsigned MSIX in `desktop/dist-store/` from the same commit as the installer; the Store signs it on upload. The manifest is `desktop/build/appxmanifest.xml`, the logos are in `desktop/build/appx/`, and `build.appx` in `desktop/package.json` holds the identity. While that identity is `SocialPro.StudioLocal` / `CN=SocialProLocal` the package only installs locally: replace both with the values Partner Center reserves before an upload.

- Studio knows it runs from the Store package through `process.windowsStore` (`desktop/src/store-package.ts`). There it leaves updates to the Store (the updater reports `store`, and Ajustes says the Store updates Studio), leaves `socialpro://` to the manifest, and gives assistants the `socialpro-mcp.exe` execution alias instead of a copy of `zv-mcp.exe`. The alias runs `zv-mcp` inside the package, so it reads the same redirected `%APPDATA%` as Studio.
- To try a package locally: `makeappx unpack` it into a folder, then `Add-AppxPackage -Register <folder>\AppxManifest.xml` with developer mode on; remove it with `Remove-AppxPackage`. A package and the installed Studio share the single-instance lock, so close Studio first, and the package reads the installed Studio's `%APPDATA%` files through Windows' redirection.
- Studio still downloads HLAE, FFmpeg and yt-dlp at boot. Store certification may refuse that; the answer comes with the first submission.

## The one hosted workflow

`.github/workflows/desktop-release.yml` is the only hosted workflow. It runs the checks (Go with `-short`, web and its ClipMind edition build, desktop, landing export, MCP Apps and the embedded view), builds the installer, and publishes only when the checks pass.

- There is no CI on pushes or pull requests. Do not add a `pull_request` trigger, a branch `push` trigger or a second workflow.
- `dry_run` defaults to true on a manual dispatch: the run builds the installer and does not publish. `publish` runs only on a `v*` tag push or with `dry_run=false`.
- The `checks` and `windows-installer` jobs run only on `main` and `v*` tags, so dispatch the dry run from `main`.

## Bundled music

The installer bundles the local-only Suno tracks (catalog entries without a `downloadUrl`). Their audio is gitignored; `node desktop/scripts/seed-bundled-music.mjs` fetches it from the `music-assets-1` GitHub release and checks each file against the `sha256` in `data/music/catalog.json`, and `assemble.mjs` refuses a missing or different file.

To add or change a track: add its entry with the `sha256` of the new file, upload every local-only track to a new `music-assets-N` release created with `--prerelease --latest=false` (so the in-app updater never reads it), and move `MUSIC_RELEASE_URL` to that tag in the same PR. A published `music-assets-N` is never edited.
