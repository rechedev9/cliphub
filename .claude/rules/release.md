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

This file holds the bar a branch clears and the release steps. The checklist that runs the bar and stops before the tag is [Release check](../skills/release-check/SKILL.md).

## What has to be green before a tag

- The checks for what you touched: [Build and check](../../AGENTS.md#build-and-check).
- `ci.yml` on `main` for the exact commit you tag: the full Go suite, `desktop`, the web builds of both editions, the landing and MCP Apps. Do not repeat it locally.
- The pin is the latest official HLAE, proved with a real capture when the pin moves. [HLAE pin and capture](capture-hlae.md).
- A rehearsal of that same commit: a manual run of the release workflow from `main`, which builds the installer that the tag publishes.

## Steps

1. Add the notes of the new version to `web/lib/release-notes.ts`, in user language, with their translations in `web/locales/release-notes.json`; Studio shows them once after the update, and `desktop/scripts/release-notes-version.test.mjs` fails without them.
2. Bump the version in `desktop/package.json` and in `landing/lib/site.ts` (`DOWNLOAD_URL`, `RELEASE_VERSION`, `INSTALLER_SIZE`). `desktop/scripts/landing-version.test.mjs` fails when the two disagree. `INSTALLER_SIZE` is in MiB; take it from the last installer built, a small drift is fine.
3. Commit `chore(release): prepare Studio X.Y.Z` on `main` and push it. The push starts `ci.yml`.
4. Start the rehearsal at once, so that both run at the same time: `gh workflow run desktop-release.yml --ref main`. Check that its `headSha` is the commit of step 3 or a later one that you also want to ship.
5. When both have passed on that commit, push an annotated tag `vX.Y.Z` ("SocialPro Studio X.Y.Z") that points to it. The workflow publishes the rehearsed installer as the `latest` GitHub Release, which the in-app updater reads. If either run is missing or failed, it stops without publishing: get it green on that commit and re-run the job. A fix that needs a new commit goes to `main`, and then both runs repeat there before the tag.
6. Once the release is published, deploy ClipMind and the landing from the same commit: [ClipMind and the VPS](clipmind.md). Until then web users run older code than Studio, and the sync contract can refuse Studio.

## The hosted workflows

`.github/workflows/ci.yml` checks every pull request, and `main` after each merge so that pull
requests find a warm cache. The repository is public, so it runs only on
GitHub-hosted standard runners, which are free, with a read-only token and no secrets.

`.github/workflows/desktop-release.yml` builds once and publishes what it built. A manual run on `main` is the rehearsal: `windows-installer` builds the installer and keeps it for 7 days, and never publishes. A `v*` tag push runs only `publish` (`ubuntu-latest`), which looks up the passed `ci.yml` push run and the passed rehearsal of the tagged commit, checks again that the HLAE pin is the latest release, downloads that installer, checks it against `SHA256SUMS.txt` and publishes it. `desktop/scripts/release-workflow.test.mjs` holds these conditions.

- The release workflow has no `pull_request` and no branch `push` trigger.
- `windows-installer` defaults to `windows-latest`: it ends before `ci.yml` does, so the owner's PC would not make a release faster. The `runner` input still offers the owner's self-hosted runner (`cliphub-release` label). Never attach `self-hosted` to a `pull_request` trigger.

`.github/workflows/flaky.yml` repeats the Go tests on `windows-latest` in random order, because `ci.yml` runs each one once. Its daily schedule takes one group of packages in turn; a manual run takes `packages`, `run` and `count` to check one suspect. It is not a release gate, and it has no `pull_request` or `push` trigger.

## Bundled music

The installer bundles the local-only Suno tracks (catalog entries without a `downloadUrl`). Their audio is gitignored; `node desktop/scripts/seed-bundled-music.mjs` fetches it from the `music-assets-1` GitHub release and checks each file against the `sha256` in `data/music/catalog.json`, and `assemble.mjs` refuses a missing or different file.

To add or change a track: add its entry with the `sha256` of the new file, upload every local-only track to a new `music-assets-N` release created with `--prerelease --latest=false` (so the in-app updater never reads it), and move `MUSIC_RELEASE_URL` to that tag in the same PR. A published `music-assets-N` is never edited.
