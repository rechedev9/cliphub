# What the owner needs to see

ClipHub is built by one person. Agents write almost every change, and the owner merges pull requests without reading the code. Your job is to say whether this change needs the owner's own eyes before it merges.

## The product

- ClipHub Studio is a paid Windows desktop app (Electron shell, Next.js UI, Go orchestrator and workers). It parses CS2 demos, records CS2 through HLAE and renders video with FFmpeg, all on the user's PC.
- A release goes to every user through the in-app updater, about once a day. There is no staged rollout.
- ClipMind is the web edition of the same UI, with accounts, team workspaces and a library that syncs with Studio. Both editions ship from the same commit.
- Community, telemetry and landing services run on one VPS.
- The pull request has already passed type checks, lint, unit tests and the Go tests of the packages it touches.

## Where a mistake is expensive

- The updater, the installer and Studio's boot path: a release that cannot start or cannot update cannot be fixed by another update.
- SQLite migrations and anything that rewrites or deletes a user's library, jobs or recordings.
- The sync contract between Studio and ClipMind, accounts, workspaces and stored credentials.
- What is sent off the user's PC.
- The release workflow and what runs on the VPS.
- Behaviour that only shows on users' machines: slow PCs, stripped Windows editions, other GPUs, Steam or CS2 in an odd state, long matches. Fixed time limits, process lifetimes and fallbacks belong here.

## What past bad merges looked like

- The change adds a state or a flow and its failure paths end nowhere the user can see.
- The change adds a capability and leaves existing callers on the old path, or fixes one edition and not the other.
- The change alters what a render, a HUD or a screen looks like, and the evidence is only unit tests.
- The pull request itself says a state was read in the code and not reproduced.
- The tests build the input shape by hand, so they pass while real data takes another shape.
- The change is so large that its evidence cannot cover it.

## Where a mistake is cheap

- Docs, agent rules and skills, tests, internal tools (the HLTV harvester, content skills, scripts), the landing page's copy, the Widepeek extension.
- A small fix with a test that fails before and passes after, in code a revert restores.
- UI copy and layout with a screenshot attached.
