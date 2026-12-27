---
name: nightly-fuzz
description: The unattended nightly cloud run that attacks ClipHub with damaged input and load (Go fuzz targets, damaged demos, the orchestrator API) to find crashes, hangs and lost data, then fixes or reports them. Use when the scheduled task "Fuzzing nocturno" fires or when asked to fuzz or stress the app.
---

# Nightly fuzz

One job: find inputs that break the app. Flaky tests and CI belong to another nightly run, and
improvements and dependencies to [Nightly maintenance](../nightly-maintenance/SKILL.md). Nobody is
awake to answer. A night without findings is a good result.

Everything runs in this machine against a throwaway data directory. Never point a script at a
deployed service, and never remove a route from `OFF_LIMITS` in `scripts/routes.mjs`: those reach
other people's servers, start programs or list the files of the disk. `api.mjs` sends all other
outbound traffic to a local proxy that refuses it.

## Run it

1. Start from a fresh `origin/main` on Linux, with the Go of `go.mod` and Node 24 or newer.
2. The real demo never enters the repository. It is split in the project files as
   `demo-recorte.dem.zst.001` and so on. Put the parts alone in a folder outside the repository and
   pass that folder as `<demo>`. Without it, run without `--demo` and say
   so in the report: the demo phase and most library routes are then untested.
3. Run in the background, and wait for it to end:

   ```bash
   node .claude/skills/nightly-fuzz/scripts/run.mjs --minutes 45 --demo <demo> --out <folder outside the repository>
   ```

It builds the binaries, splits the minutes between the three phases and writes `report.json` with
one entry per distinct failure and the input that caused it. `--only go|demos|api` runs one phase and
`--seed` repeats a night's damaged demos and API choices. Go fuzzing picks its own inputs.

| Phase | Attacks | Fails on |
|---|---|---|
| `go` | every `func Fuzz…` of the repository | a panic, or the property the target checks |
| `demos` | `zv analysis tactical` with a real demo broken inside its messages | a crash, over 4 GB, over 120 s |
| `api` | every other route of the orchestrator, 16 clients, damaged uploads, a kill and a restart | a 500, a panic, a request over 30 s, a damaged database |

Check that the night tested something before you trust it: `errors` is empty, no target was skipped,
`api.reached` stays near the last run's and `demos.read` is above zero. A phase that stopped is a
finding about the scripts: fix them.

## Triage

1. Reproduce each finding alone, twice. A Go one: copy its `input` to
   `testdata/fuzz/<target>/` and run `go test <package> -run '<target>/<file>'`. A demo: run
   `zv analysis tactical` on it. An API one: send the request in `detail` to a fresh orchestrator.
2. Drop what is not a bug: an error the app returns on purpose, a contained panic
   (`parser panicked`), the machine running out of its own memory. If a script reports noise, fix the script.
3. Shrink the input and find the cause in the code. Say what a user would have to do to hit it.

## Fix or report

Fix what has a clear cause and a small fix, with a test that fails without it. Keep the shrunk
input as an `f.Add` seed or a small test, never a demo and never a file with names or Steam IDs.
Follow [Pull request review](../../../AGENTS.md#pull-request-review) to the end: `/verify`, a review
by a new subagent, `pr-gate.mjs --check`, a PR titled `fuzz: <what>`, green CI, and the merge of that
exact commit. At most three fixes a night, worst first; report the rest.

Only report, with the cause and the proposed fix:

- capture, recording, render and the editor, migrations, and anything that deletes user data;
- the demo parser: its repository needs a new tag, which the owner approves
  ([Demo parser](../../rules/demo-parser.md));
- a way for somebody else to read data, run code or skip a permission: tell the owner in the
  thread and write nothing about it on GitHub;
- `.claude/` except this skill, `.githooks/`, workflows, versions and releases.

When a night leaves time, add one fuzz target for a decoder of user files or of downloaded data that
has none.

## Report

Answer in Spanish, in a few lines, only when there is something new: what breaks, what the user would
see, whether it is fixed (PR link) and what waits for the owner. Do not repeat a finding this thread
already reported and that still waits. With nothing new, say nothing.
