# ClipHub

This monorepo is the single index of ClipHub. The source UI is Spanish. [Desktop languages](web/locales/README.md). Rules live in `.claude/rules/`
and load on their own when a session touches the paths in their frontmatter; skills (recipes and
checklists) live in `.claude/skills/`. `CLAUDE.md` imports this file. Keep this file an index:
details belong in a rule.

## Products and verticals

ClipHub has two verticals: **clipping and YouTube content** (Shorts, Full Demo POVs, stream clips,
thumbnails) and **CS2 analysis with AI over MCP**. Three products serve them:

- **ClipHub Studio**, the Windows desktop app we sell, covers both verticals. It runs locally:
  demos, capture, renders and the user's library stay on their PC. It only reads shared data (pro
  reference, rankings, scraped pro matches) from the community API on the VPS, and syncs a library
  only when the user links a ClipMind workspace. Assistants drive it through `zv-mcp`.
- **ClipMind (ClipHub Strats)**, the web edition of the analysis at `cliphubstrats.rechedev.cloud`:
  accounts, team workspaces and a library that syncs with Studio. PC-bound features stay in Studio.
- **The content product**, the owner's own YouTube pipeline: owner-only, never in the installer. It
  runs as agent skills on the owner's PC, outside this repository, and uses Studio, `zv-mcp` and the
  HLTV harvester from here ([ADR 0004](docs/adr/0004-content-runs-as-skills.md)). Its earlier
  TypeScript start, `content/`, is frozen ([docs/content/README.md](docs/content/README.md)).
- **Widepeek** (`widepeek/`), a standalone MV3 browser extension (Chrome and Firefox) strictly for
  CS2 on `faceit.com`. Its UI is in English, it is 100% client-side with zero telemetry, and it
  ships independently from Studio and ClipMind (`pnpm --dir widepeek run zip:chrome` / `zip:firefox`).

Studio and ClipMind ship together from the same commit: every Studio release also deploys
ClipMind, or their sync contracts drift. Design and verify each change in every edition that shows
it. [ClipMind and the VPS](.claude/rules/clipmind.md).

## Layout

| Path | What it is |
|---|---|
| `web/` | Next.js UI of both editions. `web/app/api/*` proxies to the orchestrator (Studio) or to `cmd/clipmind-server` (ClipMind). `web/lib/edition-routes.ts` decides which pages and APIs each edition has |
| `desktop/` | Electron shell of Studio and the installer build |
| `cmd/`, `internal/` | Go: the orchestrator, workers, parser, recorder, editor, store and the CLIs |
| `mcp-apps/` | React views that `zv-mcp` serves as MCP Apps (built into `cmd/zv-mcp/apps/`) |
| `content/` | Frozen: the `cliphub-content` MCP server, its CLI and its SQLite state, unused since ADR 0004 ([docs/content/README.md](docs/content/README.md)) |
| `widepeek/` | Standalone Chrome and Firefox MV3 browser extension for CS2 on `faceit.com` (English UI, zero telemetry) |
| `landing/` | The public site `cliphub.rechedev.cloud`, a static export |
| `services/community` | Community API on the VPS: pro reference, rankings, pro lineups, pro matches (`pro_match_maps`) |
| `services/feedback` | Private inbox on the VPS for Enviar comentarios. [ClipMind and the VPS](.claude/rules/clipmind.md) |
| `services/telemetry` | Telemetry collector on the VPS. [Remote debugging](docs/remote-debug-tracing.md) |
| `tools/hltv-harvester` | Operator Electron tool on the owner's PC that downloads HLTV demo archives |
| `tools/chperf`, `tools/oxlint-no-comments` | A C performance probe, and the oxlint plugin behind `cliphub/no-comments` |
| `plugins/teamspeak` | TeamSpeak plugin that records team voice for Studio (`scripts/build-teamspeak-plugin.ps1`) |
| `data/`, `deploy/`, `scripts/` | Bundled game data and music catalog, VPS copies of the deploy files, build and operator scripts |

## How the pieces talk

- `desktop/src/main.ts` picks stable loopback ports (`desktop/src/stable-ports.ts`), spawns
  `zv-orchestrator.exe` and the web standalone server (`ORCHESTRATOR_URL`, `PORT`), then loads the
  UI. `web/proxy.ts` and `web/lib/api/local-request-guard.ts` reject cross-origin and DNS-rebound
  requests. [Web inside Electron](.claude/rules/web-electron.md).
- `cmd/zv-orchestrator` serves the local HTTP API (`internal/httpapi`) and the job queue. Workers in
  `internal/workers` parse demos in process (`internal/parser`) and run `zv-recorder` (CS2 capture
  through HLAE) and `zv-editor` (FFmpeg render) as subprocesses. State lives in SQLite through
  `internal/store`. The installer ships these three binaries plus `zv-mcp.exe`.
- `cmd/zv-mcp` is the stdio MCP server for assistants, an adapter over the orchestrator API
  ([docs/studio-mcp.md](docs/studio-mcp.md)). `cmd/zv` is the CLI over the same pipeline; the other
  `cmd/` tools are for development.
- ClipMind: `web/` built with `NEXT_PUBLIC_CLIPHUB_EDITION=web` talks to `cmd/clipmind-server`
  (`internal/clipmind`), which serves the same `httpapi.AnalysisRoutes()` with one SQLite library
  per workspace. Studio syncs a linked workspace through `/api/sync`.
- Pro matches: `tools/hltv-harvester` downloads HLTV archives into `%USERPROFILE%\cliphub-hltv`,
  after it asks the community API which matches the catalog already has;
  `cliphub-community prepare-hltv` scans them into analyses on the same PC; the community API on the
  VPS serves the pro match catalog that Studio reads. The harvester's `ingest` commands chain these
  steps: [tools/hltv-harvester/README.md](tools/hltv-harvester/README.md).
- On the VPS (SSH alias `openclaw`), never in the installer: ClipMind, the community API, the feedback
  inbox, telemetry and the landing.

## Build and check

- Toolchain: the Go version of `go.mod`, the Node major of `.node-version` and the pnpm of
  `packageManager` in the root `package.json`. pnpm only warns ("Unsupported engine") when `node`
  is older and then runs the scripts on it, so check `node -v` before you trust a local result.
- Go: `go vet ./...`, `go test ./...`, and `go run ./cmd/zv check` (validates the workflow
  catalog, usage text and command build targets). One test:
  `go test ./internal/<pkg> -run TestName -count=1`.
- Fast local Go loop: `go test -short ./...` skips the slow FFmpeg renders and `TestNoDeadCode`.
  CI runs the full suite on each PR. `internal/editor` alone nears the 10 min default on Windows, so
  pass `-timeout 30m` to a full run.
- One root pnpm workspace (`pnpm-workspace.yaml`: `web`, `desktop`, `landing`, `mcp-apps`,
  `tools/hltv-harvester`, `content`) with one `pnpm-lock.yaml` and a hoisted `node_modules`: install once with
  `pnpm install`, never inside a package. Shared dependency versions live in the `catalog:` of
  `pnpm-workspace.yaml`; overrides, `allowBuilds` and patches live there too.
- `pnpm run check` is the local gate and ends within 30 seconds (`scripts/check.mjs`): in parallel,
  every workspace package's `typecheck`, `lint` and `test:unit`, `go vet ./...`,
  `go run ./cmd/zv check`, the length and comment tests, and `go test -short` of the Go packages the
  branch changes. What does not finish in time is listed as `NOT CHECKED` and left to CI.
- Slow checks run in CI (`.github/workflows/ci.yml`, on every PR, GitHub-hosted runners only): the
  full Go suite, the web builds and the desktop tests that the local gate excludes. A slow new check
  goes there, never into the local gate. Do not run them locally to open or merge a PR.
  `pnpm run check:full` is the old sequential gate. The `Makefile` targets (`make check`,
  `make test`) are aliases; a Windows PC without `make` runs the commands.
- One package: `pnpm --dir <pkg> run typecheck`, `lint`, `test:unit`; `run build` for `web` and
  `landing`. One test: `pnpm --dir <pkg> exec node --test <path>.test.ts`. `landing`'s `test:unit`
  runs `next build` first, because its tests read the prerendered page.
- `web`'s `build` flattens Next's monorepo standalone output (`web/scripts/flatten-standalone.mjs`)
  so `.next/standalone/server.js` stays where the installer and the ClipMind image expect it.
- A few Full Demo editor tests depend on the FFmpeg version; Studio ships FFmpeg 8.1.2.
  [Render and the editor](.claude/rules/render-editor.md).

## Pull request review

Claude reviews and merges its own PRs. `/verify` has already shown that each commit works;
the review looks for what it breaks, and it runs before the PR exists. The `PreToolUse` hook
`.claude/hooks/pr-gate.mjs` refuses to open a PR unless `/verify` recorded the tree of its head
and the review recorded the commit. Both records stay valid through later merges of `main` that
are clean and touch none of the files of the branch. Cloud project threads load this file but not the hooks of
`.claude/settings.json`, so there run `git config core.hooksPath .githooks` before the first commit,
and open a PR only after `node .claude/hooks/pr-gate.mjs --check` exits 0.

1. Run `git fetch origin` and the cheap checks of what you touched: tests, lint and typecheck.
   Review before the last `/verify`, so that a fix does not make you run the change twice.
2. Start a new subagent, never a fork, and give it only the branch name and this task: run
   `/code-review high` with the Skill tool on everything the branch changes against `origin/main`,
   committed or not, and return the findings. Run from the author session, the review can load
   there and repeat the author's assumptions.
3. When the diff touches sign-in, sessions, secrets, the local request guard, workspace sync, the
   updater or the release workflow, run `/security-review` on the branch too.
4. Check each finding against the code and fix the confirmed ones, then run `/verify` on the
   final state and commit.
5. The repository is public, so never write a security finding on the PR and never pass `--comment`,
   which posts every finding. Tell the owner in the session. If the PR fixes a hole that is already
   in a release, ask the owner before the first push, and wait for their answer before you push the
   fix: the push makes it public.
6. When every finding is fixed or answered, record the reviewed commit in Git Bash:
   `git rev-parse HEAD > "$(git rev-parse --git-path review-head)"`. Never record a commit that the
   review did not cover, apart from the fixes to its findings and merges of `main`.
7. Run `pnpm run check`, push, open the PR and write in its body what the review found and fixed,
   or why a finding was dismissed.
8. Run `git fetch origin`, bring the branch up to date with `origin/main`, run `pnpm run check`,
   push, and wait for CI to pass on the last commit (`gh pr checks <PR number> --watch`, in the
   background). Never merge with CI red, pending or absent. The full suite also runs on `main` before each release
   ([Release check](.claude/skills/release-check/SKILL.md)).
9. Merge that exact commit with `gh pr merge <PR number> --squash --match-head-commit <commit>`. In a
   cloud session, where `gh pr` fails, use
   `gh api -X PUT repos/<owner>/<repo>/pulls/<PR number>/merge -f merge_method=squash -f sha=<commit>`.

One round is enough: later commits may only fix its findings or bring in `main`, and a fix that
changes the design needs a new review. Report the merged commit and what the review found.

Ask the owner before you merge, and wait for a yes in the session, when the PR:

- changes or deletes stored data in a migration;
- fixes a security hole that is already in a release;
- loosens this section, `/verify`, the hooks or the permissions in `.claude/`.

Publishing a release or pushing a tag always needs the owner's yes too.

## Golden rules

Each rule names what enforces it. "Review only" means nothing fails when an agent skips it: those are the next to turn into a check. Follow the link before you work around one.

| Rule | Enforced by |
|---|---|
| Source files stay at or under 1000 lines. Files already past it are frozen: they shrink, never grow, and no max is raised. [Split a file](.claude/skills/split-file/SKILL.md) | `TestGoFileLength` (`cmd/zv`), oxlint `max-lines` |
| Code has no comments and no `eslint-*` or `oxlint-*` directives; only `//go:build`, `//go:embed`, a generated-code header, `/// <reference` and a shebang are allowed. Files that had comments before the rule are frozen in a `comment-baseline.json` that only shrinks: never raise a count or add a file. A lint exception goes in the package's `.oxlintrc.json` `overrides`. After you delete comments, lower the baseline with `go test ./cmd/zv -run TestNoComments -shrink-comment-baseline` or `node ../tools/oxlint-no-comments/shrink-baseline.mjs` in the package | `TestNoComments` and `TestCommentBaselinesOnlyShrink` (`cmd/zv`); oxlint `cliphub/no-comments` (`tools/oxlint-no-comments`) in every pnpm package |
| No production function that only tests call; a helper that only `_windows.go` code calls lives in a `_windows.go` file | `TestNoDeadCode` (`cmd/zv`, pinned `deadcode` and `staticcheck U1000` for Windows and Linux). `-short` skips it, so a `-short` run proves nothing about dead code |
| UI code calls an API only through `apiFetch` (`web/lib/api/edition-fetch.ts`), and a shared component gates a Studio-only call on `currentEdition()`. [ClipMind and the VPS](.claude/rules/clipmind.md) | oxlint `no-restricted-globals` (bare `fetch`, `XMLHttpRequest`) in web; `apiFetch` refuses a route the edition lacks (`web/lib/api/edition-fetch.test.ts`). The gate itself is review only |
| Heavy temporary files follow `ZV_DATA_DIR`: the orchestrator points `TMP` and `TEMP` at `<data>/cliphub-tmp` for itself and its child processes, and empties it at start only when the folder carries its marker. Code that runs elsewhere passes a directory under the data folder. A program that outlives Studio (Steam, Explorer) starts with `tempenv.Original()` | `TestSystemTempCallSites` (`cmd/zv`), `TestDataTempDirReachesThisProcessAndItsChildren` (`cmd/zv-orchestrator`); the environment of a new long-lived program is review only |
| A UI feature lands with its `cmd/zv-mcp` tool, `serverInstructions` and `docs/studio-mcp.md` row. [MCP parity](.claude/rules/mcp-parity.md) | `TestEveryRouteHasAnMCPTool` (`internal/httpapi`) for a new route; a feature on an existing route is review only |
| A store method lands in SQLite and memory with a shared contract test. [SQLite store](.claude/rules/store-sqlite.md) | Contract tests in `internal/store` |
| No new e2e suites, verification scripts, evidence folders or reports; the one test to extend is the `internal/pipeline` golden test. The `cmd/zv/*_e2e_test.go` CLI tests and the smoke and capture-lab scripts under `scripts/` are older than this rule: do not add siblings to them. [Render and the editor](.claude/rules/render-editor.md) | Review only |
| Local checks end within 30 seconds; slow checks run in CI on the PR, which must pass before the merge. Pull request workflows never use the self-hosted runner. [Release](.claude/rules/release.md) | `scripts/check.mjs` (budget); the rest is review only |
| Before each commit, invoke [`/verify`](.claude/skills/verify/SKILL.md) with the Skill tool to check the staged change, run it when behavior changes and record the tree. | With `CLAUDECODE` set, `.githooks/pre-commit` rejects a missing or mismatched tree ID. The `SessionStart` hook in `.claude/settings.json` sets `core.hooksPath`. |
| Before opening a PR, `/verify` has passed on its head and [`/code-review`](#pull-request-review) has run once on the branch, plus `/security-review` for sensitive areas, with every finding fixed or answered. | `.claude/hooks/pr-gate.mjs` (`TestPullRequestGate` in `cmd/zv`) checks both records, in cloud project threads only when the agent runs it with `--check`; that the review ran and its findings were answered is review only |
| A user-visible change is checked by hand in a throwaway Studio profile, never the real `%APPDATA%\cliphub-studio` or the session's `cliphub-studio` MCP; the profile is deleted after. [Verify in Studio](.claude/skills/verify-in-studio/SKILL.md) | Review only |
| The repository is public: `<user>` and `%APPDATA%`, never tokens, keys, support codes or `agent-session.json` contents | Review only |

## Index

### Rules

- [HLAE pin and capture](.claude/rules/capture-hlae.md): CS2 updates, the HLAE pin, capture pitfalls.
- [Demo parser](.claude/rules/demo-parser.md): our CS2 demo parser `demo-parser-rsn`, how it reads odd data, and how to change, tag and prove it.
- [Render and the editor](.claude/rules/render-editor.md): FFmpeg 8.1.2, the `internal/pipeline` golden test, render-attempt ownership, startup reconcile, the Full Demo artifact cache, plan hashes, HUD and overlays.
- [SQLite store](.claude/rules/store-sqlite.md): migrations and the paired SQLite and memory repositories.
- [MCP parity](.claude/rules/mcp-parity.md): what a UI change updates under `cmd/zv-mcp` and in `docs/studio-mcp.md`.
- [Web inside Electron](.claude/rules/web-electron.md): the desktop edition's Chromium, the local request guard, the capability cookie, `landing/`, the WebMCP preview, React attribute types.
- [ClipMind and the VPS](.claude/rules/clipmind.md): the web edition, Studio sync, the servers on the VPS, and how ClipMind and the landing are deployed.
- [Release](.claude/rules/release.md): the bar before a tag, and the hosted workflows.
- [Content product](.claude/rules/content.md): `content/` is frozen; its boundaries, its derived state, and how to run and check it.

### Skills

- [Feature with MCP](.claude/skills/feature-with-mcp/SKILL.md): a Studio screen, flow or control is added or changed.
- [Store method](.claude/skills/store-method/SKILL.md): `internal/store` gains or changes a method or a migration.
- [Split a file](.claude/skills/split-file/SKILL.md): a file nears 1000 lines, or `TestGoFileLength` or `max-lines` fails.
- [Update pipeline goldens](.claude/skills/update-golden/SKILL.md): `go test ./internal/pipeline` fails on a golden diff.
- [Verify in Studio](.claude/skills/verify-in-studio/SKILL.md): run Studio from source and check a change by hand.
- [Verify](.claude/skills/verify/SKILL.md): before each commit, run the applicable checks, try the change and record the staged tree for `.githooks/pre-commit`.
- [Release check](.claude/skills/release-check/SKILL.md): the HLAE check, CI and the installer rehearsal on the commit to tag. It does not publish.
- [Nightly maintenance](.claude/skills/nightly-maintenance/SKILL.md): the unattended nightly run that improves one thing, reviews it and merges it.
- [Nightly fuzz](.claude/skills/nightly-fuzz/SKILL.md): the unattended nightly run that attacks the app with damaged input and load, and fixes or reports what breaks.

### Docs

- `docs/incidents.md`: domain rules and incident history (HLAE pin, Full Demo audio and overlays, telemetry, performance, release steps). The rules name its sections.
- [DESIGN.md](DESIGN.md): canonical Spatial Dark Studio design system for SocialPro Studio desktop and SocialPro Cut (`[data-edition="desktop"]`).
- [docs/studio-mcp.md](docs/studio-mcp.md): the Studio MCP server, its design and its tool table.
- [docs/remote-debug-tracing.md](docs/remote-debug-tracing.md): telemetry error events and the log channel, and how to query them.
- [docs/adr/](docs/adr/): architecture decisions. [ADR 0003](docs/adr/0003-content-vertical-and-monorepo.md) holds the monorepo plan; [ADR 0004](docs/adr/0004-content-runs-as-skills.md) moves the content flow to skills and freezes `content/`.
- [docs/content/README.md](docs/content/README.md): what the frozen `content/` package holds, its state tables and its tools.
- [tools/hltv-harvester/README.md](tools/hltv-harvester/README.md): the harvester's store, its modes and the `ingest` commands.
- `docs/product-vision.md` is a human doc on the product direction. Agents need not read it.

## Agent skills

What the engineering skills (grilling, specs, tickets, triage) read before they work:

- [Issue tracker](docs/agents/issue-tracker.md): issues and specs live in this repo's GitHub Issues.
- [Triage labels](docs/agents/triage-labels.md): the five default triage labels.
- [Domain docs](docs/agents/domain.md): single-context, with `GLOSSARY.md` at the root and ADRs in `docs/adr/`.

## Issues

Outside contributors only file issues, through their own AI agent. `CONTRIBUTING.md` tells that
agent what evidence to collect and `.github/ISSUE_TEMPLATE/bug-report.md` holds the sections.
Keep both in step with the PR body sections and with what `studio_status` returns
(`cmd/zv-mcp/tools.go`, instructions in `cmd/zv-mcp/main.go`).

## Maintenance

- When agents repeat a mistake, add a test or lint first. Write a rule only for what a check cannot catch.
- A correction for a rule already in the Golden rules table, marked "Review only", is a repeat: turn it into a check in the same change. Drop a row once its mistake can no longer be written.
- A rule states the invariant and names the test, linter or `docs/incidents.md` section behind it. It does not copy counts, lists or messages from the code.
- A rule changes in the same PR as the code it describes. [Verify](.claude/skills/verify/SKILL.md) checks it, and [Release check](.claude/skills/release-check/SKILL.md) rereads the rules before each release.
- Each fact lives in one file; the others link to it.
- A spec of a shipped feature is deleted once it ships; its still-true invariants move into the rule for that area.
