---
name: verify
description: Verify that the staged ClipHub change works, with the checks for the touched files and a throwaway Studio built from the branch when behavior changes, and record the verified tree for the pre-commit hook. Use before every commit, docs and tests included, or when asked to verify a change.
---

# Verify

This step answers whether the change works and follows the repository rules. Finding bugs with fresh eyes is the job of `/code-review` before the [pull request](../../../AGENTS.md#pull-request-review) opens.

## Check the staged change

1. Stage only the intended changes. Leave unrelated edits and `scratch.txt` alone. Save the tree ID from `git write-tree`, inspect `git diff --cached` and run `git diff --cached --check`.
2. Apply the relevant [golden rules](../../../AGENTS.md#golden-rules) for the touched paths, including MCP parity, store contracts, size limits, secrets and changes to rules or incident docs.
3. Run only the applicable checks below. Reuse passing results for unchanged inputs. Check that unstaged edits do not mask failures in the staged version.

- Go changes require `go vet ./...` and tests for the touched packages. Run `go test ./cmd/zv -run 'TestGoFileLength|TestNoComments|TestCommentBaselinesOnlyShrink' -count=1` for Go source changes. Include `TestNoDeadCode` when functions or their callers change.
- For each affected pnpm package, run its available `typecheck`, `lint` and `test:unit` scripts. Keep static imports together at the top, avoid re-exports and use typed options beyond two parameters. Outside test mocks, reject `any`, assertions except `as const`, non-null assertions, TypeScript suppressions and lint disables.
- Follow the no-comments rule and lower affected baselines. Changed tests should catch a named regression instead of pinning text or counts.
- For visible changes, verify Spanish copy with accents and no em or en dashes, and check [translation placeholders](../../../web/locales/README.md) in the changed copy.
- For documentation alone, check changed links and commands.

Fix and stage failures caused by this change, then repeat affected checks on the new tree. Fix a failure outside the change too, in its own commit, and name it in the reply; only a fix too big for the session moves to its own PR, opened right away (the user's rule, 2026-11-27: deferred failures boomerang).

## Run the change

Passing tests do not show that a feature works. When the change affects what a user sees or the import, capture or render flow, follow [Verify in Studio](../verify-in-studio/SKILL.md): exercise the changed flow and one failure path. For a CLI, MCP or server change, run the affected command, tool or route from the branch build and read its output. MCP and orchestrator checks use the branch's `bin\zv-mcp.exe` and Studio on a throwaway profile, as that skill describes, never the session's `cliphub-studio` MCP: it runs the installed version on the real library. Documentation, tests and refactors without a behavior change skip this section.

Run it once on the final state of the change. A later commit repeats it only when it touches the code behind what you checked. If something cannot be run on this PC, report it as not verified; never count it as a pass.

## Record the verified tree

After the checks pass, set `checked` to the saved tree ID in Git Bash and run this guard.

```bash
test -n "$checked" && test "$checked" = "$(git write-tree)" &&
  printf '%s\n' "$checked" > "$(git rev-parse --git-path verify-tree)"
```

If the index changes, check the new tree before recording it. Report the checks run, what you did and saw in the app, and any gaps.
