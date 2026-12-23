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

## Steps

1. Bump the version in `desktop/package.json` and in `landing/lib/site.ts` (`DOWNLOAD_URL`, `RELEASE_VERSION`, `INSTALLER_SIZE`). `desktop/scripts/landing-version.test.mjs` fails when the two disagree.
2. Commit `chore(release): prepare Studio X.Y.Z` on `main` and push it.
3. Push an annotated tag `vX.Y.Z` ("SocialPro Studio X.Y.Z"). The workflow builds the installer and publishes the GitHub Release as `latest`, which the in-app updater reads.
4. Once the release is published, deploy ClipMind and the landing from the same commit: [ClipMind and the VPS](clipmind.md). Until then web users run older code than Studio, and the sync contract can refuse Studio.

## The hosted workflows

`.github/workflows/ci.yml` checks every pull request, and `main` after each merge so that pull
requests find a warm cache. The repository is public, so it runs only on
GitHub-hosted standard runners, which are free, with a read-only token and no secrets.

`.github/workflows/desktop-release.yml` builds and publishes. It splits checks across `checks-web` (`ubuntu-latest`: web, ClipMind build, landing export, MCP Apps and capturelab) and `checks-windows` (Go with `-short` and `desktop`), builds the installer in `windows-installer`, and publishes in `publish` (`ubuntu-latest`) only when every job passes.

- The release workflow has no `pull_request` and no branch `push` trigger.
- `checks-windows` and `windows-installer` default to the owner's self-hosted Windows runner (`cliphub-release` label). Manual dispatches expose a `runner` input (`self-hosted` or `windows-latest`) as a cloud fallback. Never attach `self-hosted` to a `pull_request` trigger.
- `dry_run` defaults to true on a manual dispatch: the run builds the installer and does not publish. `publish` runs only on a `v*` tag push or with `dry_run=false`.
- The check and installer jobs run only on `main` and `v*` tags, so dispatch the dry run from `main`.

## Bundled music

The installer bundles the local-only Suno tracks (catalog entries without a `downloadUrl`). Their audio is gitignored; `node desktop/scripts/seed-bundled-music.mjs` fetches it from the `music-assets-1` GitHub release and checks each file against the `sha256` in `data/music/catalog.json`, and `assemble.mjs` refuses a missing or different file.

To add or change a track: add its entry with the `sha256` of the new file, upload every local-only track to a new `music-assets-N` release created with `--prerelease --latest=false` (so the in-app updater never reads it), and move `MUSIC_RELEASE_URL` to that tag in the same PR. A published `music-assets-N` is never edited.
