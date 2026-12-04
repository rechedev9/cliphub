---
name: release-check
description: Pre-release checklist for ClipHub Studio. Rereads the rules, runs the full local checks and the latest-HLAE check, updates the published Studio to the release candidate through the local update feed, and dispatches a dry run of desktop-release.yml. Use when asked to prepare, check or dry-run a Studio release, or before the version bump and the vX.Y.Z tag. Never publishes or tags.
---

# Release check

This checklist proves the tree. It does not bump the version, tag or publish; those steps and the bar it checks are in [Release](../../rules/release.md).

Run it from a clean `main` that already contains the change.

## 1. Reread the rules

Read `.claude/rules/` against the code and the `docs/incidents.md` sections they cite. Report a rule that drifted from the test, the linter or the incident; its fix goes in a PR before the release. This is the review named in [Maintenance](../../../AGENTS.md#maintenance).

## 2. Full local checks

```bash
go vet ./...
go test ./... -count=1 -timeout 30m
go run ./cmd/zv check
node --test scripts/capturelab/*.test.mjs
pnpm --dir web run typecheck
pnpm --dir web run lint
pnpm --dir web run test:unit
pnpm --dir web run build
pnpm --dir desktop run typecheck
pnpm --dir desktop run lint
pnpm --dir desktop run test:unit
NEXT_PUBLIC_CLIPHUB_EDITION=web pnpm --dir web run build
pnpm --dir landing run typecheck
pnpm --dir landing run lint
pnpm --dir landing run build
pnpm --dir mcp-apps run typecheck
pnpm --dir mcp-apps run lint
pnpm --dir mcp-apps run test:unit
node mcp-apps/scripts/build.mjs --check
```

The last `web` build is the ClipMind edition, which ships from the same tag. `build.mjs --check` fails when `cmd/zv-mcp/apps/` is older than `mcp-apps/src`.

Do not use `go test -short` here: the release workflow already runs that, and it skips the slow FFmpeg renders and `TestNoDeadCode`.

## 3. Latest HLAE

```bash
node --no-warnings desktop/scripts/check-hlae-latest.mjs
```

If it fails, the pin in `desktop/src/hlae-tool.json` is behind. Stop: bumping it needs a real capture. [HLAE pin and capture](../../rules/capture-hlae.md).

## 4. Dry run of the release workflow

```bash
gh workflow run desktop-release.yml --ref main -f dry_run=true
gh run list --workflow desktop-release.yml --limit 1
gh run watch <run-id>
```

Keep `dry_run=true` and `--ref main`; [Release](../../rules/release.md) says why.

## 5. Update N to N+1 through the local feed

N is the release users have now; N+1 is the candidate built from this `main`. Prepare the scenario with [Update N to N+1 through a local feed](../verify-in-studio/SKILL.md#update-n-to-n1-through-a-local-feed), in a second Windows account or a VM, with these two changes:

- N is the published installer, not a build: `gh release download v<N> --pattern 'ClipHub.Studio.Setup.*.exe' --dir C:\temp\cliphub-n`.
- N+1 is `pnpm --dir desktop run dist` from this `main` with `version` in `desktop/package.json` set, uncommitted, to the version you are about to tag. Set it back afterwards.

Print this checklist for the owner, who does the clicks; the agent does not click and adds no IPC or CLI hook for it:

```text
1. Install N (C:\temp\cliphub-n) in the test account and start it.
2. No running work: wait until the header offers Reiniciar, click it.
   Studio closes, installs and comes back on its own.
3. Reinstall N, start it, import a demo and start a render.
4. While the render runs, click Reiniciar: Studio refuses with a visible
   message that names the running work. Nothing closes.
5. When the render ends, click Reiniciar again: Studio updates and comes back.
6. Tell the agent when each step is done or what you saw instead.
```

After steps 2 and 5, check the evidence yourself:

- The installed version is N+1: `studio_status`, or `DisplayVersion` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall` for SocialPro Studio (its `DisplayName`; the install folder is still `ClipHub Studio`).
- `studio.log` in the test account's `%APPDATA%\cliphub-studio` has `[update] local update feed active`, the download, the verify and the install, and for step 4 the refusal; no `[update] waiting` loop.
- The http server log shows `/releases/latest`, `SHA256SUMS.txt` and the installer.

Clean up as that recipe says. A failure here blocks the tag like a red check.

The check is finished when steps 2 and 3 are green, the dry run is green and N updated to N+1 in both scenarios of step 5. Report the run URL, the update evidence and anything that drifted in step 1.
