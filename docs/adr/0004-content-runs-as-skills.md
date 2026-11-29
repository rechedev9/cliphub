---
status: accepted, supersedes the content-product decisions of ADR 0003
---

# The content flow runs as agent skills, and `content/` is frozen

ADR 0003 planned to move the owner's YouTube content flow into `content/` as TypeScript tools, under the rule "Tools over prompts": every step with one right answer becomes a tool, and skills shrink to when to call it. The owner reversed that on 2026-11-29. The flow runs as agent skills on the owner's PC, outside this repository, and code exists only where an agent cannot do the step or where a named incident needs a hard stop.

## Decision

- **Skills hold the flow.** Watching HLTV and FACEIT, picking the map, the player and the play, the day's plan, titles and copy, thumbnails and clean-up are steps an agent runs from the owner's skills, with its own judgment. Claude scheduled tasks stay the runner, and their prompts only name the skill to follow. State stays in the per-map JSON records on the owner's PC.
- **Code is for capabilities.** A step becomes code when the agent has no other way to do it: Studio and its `zv-mcp` server, the HLTV harvester, the YouTube Data API upload, a render.
- **Code is for barriers.** A step also becomes code when an incident shows that a rule in a skill was not enough. On 2026-11-28 a run read the upload cadence, reasoned around it and put 13 videos up in 15 minutes; the upload tool now picks every slot and refuses the rest. A barrier names its incident.
- **`content/` is frozen.** The `cliphub-content` server leaves the root `.mcp.json`, so a session of this repo no longer starts it. It gets no new tools or features; a change keeps `pnpm run check` green or removes the package. Reviving it takes a new ADR.
- **The thumbnail spec and the pixel-art skill go.** `docs/content/thumbnails.md` described a renderer that will not be written, and `.claude/skills/shorts-thumbnail` has no caller left.
- **What ADR 0003 keeps.** The monorepo layout, the root pnpm workspace, the single HLTV ingest against `pro_match_maps` and the agent docs stand. Its sections on the content product, tools over prompts, thumbnails, state, metrics and the runner, and its planned PRs 5 to 9, are replaced by this ADR.

## Why

- **Scripts were not what failed.** Of 150 scheduled runs reviewed between 2026-11-27 and 2026-11-29, none failed and no script crashed. Production stopped because Studio was closed, and the worst incident was the agent's judgment around a rule, which a barrier in the upload tool fixed.
- **The rules were scattered, not missing.** The same rule lived in a task prompt, an archived routine and two skills, and they disagreed. One skill per job, with each rule in one place, fixed that without new code.
- **The planned tools would encode judgment as validation.** Ranking a day's matches or choosing a hook needs reading and taste; a tool that validates those inputs adds code to maintain and still needs the agent to decide.
- **Little of the plan exists.** Only the state tools and the legacy importer of `content/` were built, and their SQLite state duplicates the JSON records the flow still uses.

## Considered options

- **Finish ADR 0003's PRs 6 to 9.** Rejected: more code to maintain for steps an agent does well from a skill, with the same judgment calls left to the agent.
- **Delete `content/` now.** Rejected for now: freezing is reversible and costs only its tests in `pnpm run check`; removing it is a later choice of the owner.
- **Move the owner's skills into this repository.** Rejected: the repository is public, and the skills hold the owner's accounts, folders and channel decisions.

## Consequences

- An agent that wants to add a content tool needs a new ADR that supersedes this one.
- `pnpm run check` still runs the typecheck, lint and tests of `content/` until it is removed.
- The HLTV harvester stays a tool in this repository. The content flow runs a build of `main` kept apart from any working checkout, so a branch someone has checked out cannot take away a mode the flow needs.
