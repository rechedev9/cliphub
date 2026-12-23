---
name: release-check
description: Pre-release checklist for ClipHub Studio. Rereads the rules, runs the latest-HLAE check, and gets CI and the rehearsal of desktop-release.yml green on the commit to tag. Use when asked to prepare, check or rehearse a Studio release, or before the version bump and the vX.Y.Z tag. Never publishes or tags.
---

# Release check

This checklist proves the commit. It does not bump the version, tag or publish; those steps and the bar it checks are in [Release](../../rules/release.md).

Run steps 1 and 2 from a clean `main` before the version bump, and step 3 on the bump commit, because the tag publishes the installer that the rehearsal builds.

## 1. Reread the rules

Read `.claude/rules/` against the code and the `docs/incidents.md` sections they cite. Report a rule that drifted from the test, the linter or the incident; its fix goes in a PR before the release. This is the review named in [Maintenance](../../../AGENTS.md#maintenance).

## 2. Latest HLAE

```bash
node --no-warnings desktop/scripts/check-hlae-latest.mjs
```

If it fails, the pin in `desktop/src/hlae-tool.json` is behind. Stop: bumping it needs a real capture. [HLAE pin and capture](../../rules/capture-hlae.md).

## 3. CI and the rehearsal, on the commit to tag

The push of the bump commit starts `ci.yml`, which runs the full suite. Start the rehearsal right after the push, without waiting for CI:

```bash
gh workflow run desktop-release.yml --ref main
gh run list --workflow desktop-release.yml --event workflow_dispatch --limit 1 --json databaseId,headSha
gh run list --workflow ci.yml --branch main --event push --limit 1 --json databaseId,headSha
gh run watch <run-id> --exit-status
```

Both runs must show the same `headSha`, and that is the commit to tag. A rehearsal never publishes. To rehearse the workflow itself, without a release in sight, skip the bump.

The check is finished when the HLAE check, CI and the rehearsal pass. Report both run URLs, the commit and anything that drifted in step 1.
