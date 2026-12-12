---
name: post-work-review
description: Check the staged ClipHub change before each commit and record the checked tree for the pre-commit hook.
---

# Post-work review

Limit this step to repository rules and checks for the staged files. Leave independent code review to the [PR workflow](../../../AGENTS.md#branch-review).

## Check the commit

1. Stage only the intended changes. Leave unrelated edits and `scratch.txt` alone. Save the tree ID from `git write-tree`, inspect `git diff --cached` and run `git diff --cached --check`.
2. Apply the relevant [golden rules](../../../AGENTS.md#golden-rules) for the touched paths, including MCP parity, store contracts, size limits, secrets and changes to rules or incident docs. Skip the separate diff-review pass.
3. Run only the applicable checks below. Reuse passing results for unchanged inputs. Check that unstaged edits do not mask failures in the staged version.

- Go changes require `go vet ./...` and tests for the touched packages. Run `go test ./cmd/zv -run 'TestGoFileLength|TestNoComments|TestCommentBaselinesOnlyShrink' -count=1` for Go source changes. Include `TestNoDeadCode` when functions or their callers change.
- For each affected pnpm package, run its available `typecheck`, `lint` and `test:unit` scripts. Keep static imports together at the top, avoid re-exports and use typed options beyond two parameters. Outside test mocks, reject `any`, assertions except `as const`, non-null assertions, TypeScript suppressions and lint disables.
- Follow the no-comments rule and lower affected baselines. Changed tests should catch a named regression instead of pinning text or counts.
- For visible changes, verify Spanish copy with accents and no em or en dashes, check [translation placeholders](../../../web/locales/README.md) and confirm the [throwaway Studio check](../verify-in-studio/SKILL.md). For documentation alone, check changed links and commands.

Fix and stage failures caused by this change, then repeat affected checks on the new tree. Fix a failure outside the change too, in its own commit, and name it in the reply; only a fix too big for the session moves to its own PR, opened right away (the user's rule, 2026-11-27: deferred failures boomerang).

## Record the checked tree

After the checks pass, set `checked` to the saved tree ID in Git Bash and run this guard.

```bash
test -n "$checked" && test "$checked" = "$(git write-tree)" &&
  printf '%s\n' "$checked" > "$(git rev-parse --git-path post-work-review)"
```

If the index changes, check the new tree before recording it. Report checks run and any gaps.
