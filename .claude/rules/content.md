---
paths:
  - "content/**"
  - "docs/content/**"
---

# Content product

`content/` is frozen ([ADR 0004](../../docs/adr/0004-content-runs-as-skills.md)): the owner's YouTube content flow runs as agent skills outside this repository, and no `.mcp.json` starts the `cliphub-content` server. What the package holds is in [docs/content/README.md](../../docs/content/README.md). This file holds only what to do and not do in the code; do not copy the README here.

## Frozen

- Add no tool, feature or dependency to `content/`. A change keeps `pnpm run check` green (a catalog bump, a lint the gate now needs) or removes the package.
- Do not register `cliphub-content` in an `.mcp.json` again. Reviving the package takes a new ADR that supersedes ADR 0004.

## Boundaries

- Do not call the orchestrator API, open Studio's `jobs.db` or import Go code. Studio is reached through `content/src/studio/client.ts` alone: [MCP parity](mcp-parity.md).
- The repository is public and the state is the owner's: no state file, `content/config.local.json` or token is committed, and no config key holds a token. `content/src/config.test.ts` fails when a source file names a user's home folder or the config takes an unknown key.

## State

- Do not store a stage or a status, and do not write a step of a map outside `record_map_event`. The README's "State" says why. Test: `content/src/mcp/state-tools.test.ts`.
- Change the schema by appending a migration in `content/src/state/store.ts`. Do not edit one that has run.

## Run and check

- `pnpm --dir content run cli <tool> [json]` runs a tool in process; `pnpm --dir content run mcp` runs the server by hand.
- Tests spawn a fake Studio MCP (`content/src/studio/fake-studio-server.ts`) and a temporary state file (`content/src/testing/harness.ts`). They never touch the real state or the real Studio.
- `pnpm --dir content run typecheck`, `lint` and `test:unit`. The release workflow does not run them, so `pnpm run check` is the only gate for this package.
