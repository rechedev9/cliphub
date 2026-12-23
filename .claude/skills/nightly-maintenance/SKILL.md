---
name: nightly-maintenance
description: The unattended nightly cloud run that makes one improvement to the repository (CI, lint and test speed, flaky tests, missing tests, dependencies, dead or duplicated code), reviews it with a fresh agent and merges it. Use when the scheduled task "Mejora nocturna del repo" fires or when asked to run it by hand.
---

# Nightly maintenance

Nobody is awake to answer, and what merges ships in the next release. One night, one topic, one
small PR. A night with nothing worth merging is a good result.

## Choose the topic

Read the previous PRs titled `nightly:`, open and closed, so you do not repeat an idea that was
already measured and dropped. An open one comes first: finish it or close it with the reason.

Take the one that helps most tonight:

1. **A flaky test**: the same commit failed and then passed, or CI on `main` failed for no change
   of its own. Fix the cause. A retry, a longer sleep or a skip is not a fix.
2. **CI, local check or lint time**: the critical path of `ci.yml`, or `scripts/check.mjs` not
   finishing within its budget.
3. **A missing test** for a bug that reached users: recent `fix:` commits and issues. Show that the
   test fails without the fix.
4. **Dependencies**: known vulnerabilities first, then minor and patch versions.
5. **Dead or duplicated code**: one cluster per PR.

## Out of reach

Report these and change nothing in them, because a failure only shows on the owner's PC or cannot
be undone:

- capture and recording, the HLAE, CS2 and FFmpeg pins, render and the editor;
- migrations and anything that deletes user data;
- `desktop-release.yml`, versions, tags, releases and deploys;
- `.claude/`, `.githooks/`, `AGENTS.md`, `CLAUDE.md` and this skill.

Tests for those areas are allowed; their production code is not.

A faster run never comes from checking less: do not remove, skip or narrow a test, relax a lint
rule, raise a baseline or a budget, or drop a `ci.yml` job or trigger. A test that only moves to
another job or shard must still run exactly once.

## Do it

1. Start from a fresh `origin/main`. Set `git config core.hooksPath .githooks`.
2. For a speed change, take the baseline first: the step durations of the last five successful CI
   runs on `main` (`gh api repos/<owner>/<repo>/actions/runs/<id>/jobs`).
3. Make the change and follow [Pull request review](../../../AGENTS.md#pull-request-review) to the
   end: [Verify](../verify/SKILL.md), a review by a new subagent that gets only the branch name,
   the fixes, `pr-gate.mjs --check`, a PR titled `nightly: <what>`, and green CI. Ask that
   reviewer to also report any coverage the diff loses and any excluded area it touches.
4. A speed change merges only if the PR's own runs beat the baseline by 10% of what it targets or
   by 30 seconds of CI wall time. Re-run once to rule out a lucky runner. Otherwise close the PR
   with the numbers.
5. Merge that exact commit. If anything refuses the merge (red CI, a permission block, an open
   finding you cannot fix), leave the PR open and say why. Do not work around it.

## Report

Answer in Spanish, in a few lines: what changed, the numbers before and after, what the review
found, and the PR link. Add what you found out of reach, once; do not repeat it on later nights.
With nothing to merge and nothing new to report, say nothing.
