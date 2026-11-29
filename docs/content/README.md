# ClipHub content (frozen)

`content/` (package `cliphub-content`) is frozen by [ADR 0004](../adr/0004-content-runs-as-skills.md).
The owner's YouTube content flow (full-map POVs, Shorts and thumbnails for the ClipHub channel) runs as
agent skills on the owner's PC, outside this repository, and keeps its state in per-map JSON records.
This package gets no new tools, and no `.mcp.json` starts it. This file describes the code as it stands,
for whoever removes or revives it.

The package is an stdio MCP server, `cliphub-content`, that reaches Studio only through Studio's own MCP
(`zv-mcp`). A thin CLI (`pnpm --dir content run cli <tool> [json]`) runs the same tools in process, and
`pnpm --dir content run mcp` runs the server by hand. It is for the owner only and is not part of the
Studio installer.

## State

One SQLite file (`node:sqlite`) per PC, at the path in `content/config.local.json` (default
`%LOCALAPPDATA%\cliphub-content\state.db`).

| Table | Holds |
|---|---|
| `maps` | one row per map POV: source (`event`, `faceit` or `clip`), player, match facts, stats, demo, Studio job, the POV upload, a skip and the clean-up time |
| `shorts` | each Short of a map: segments, play, files, copy, YouTube id, related-video link and thumbnail check, or why it was not published |
| `uploads` | YouTube upload receipts |
| `metric_snapshots` | raw API JSON with the time it was fetched |
| `migrations` | the applied schema versions |

A map's stage (`open`, `ready`, `done`, `cleaned`, `skipped`) and each Short's status are derived from
these fields in `content/src/state/model.ts`, never stored. `record_map_event` is the only way to change
them and refuses an illegal step, such as cleaning a map that is not done. Legacy fields without a
column are kept in a `legacy_json` column, so an import loses nothing.

Config: `content/config.example.json` is the template; copy it to `content/config.local.json`
(gitignored). `CLIPHUB_CONTENT_*` variables override it (`CONFIG`, `STATE_PATH`, `LEGACY_MAPS_DIR`,
`LEGACY_METRICS_DIR`, `STUDIO_MCP_COMMAND`). The config never holds a token.

## MCP tools

| Tool | Does |
|---|---|
| `content_status` | config found, state path and schema version, row counts, whether `zv-mcp` answers `studio_status` |
| `list_maps`, `get_map` | maps with their derived stage and statuses |
| `record_map_event` | one step of a map: POV or Short published, Short linked, thumbnail checked, skips, clean |
| `import_legacy_state` | reads the old `map.json` folders, their `*.youtube.json` receipts, `channel-snapshots.jsonl` and `videos-latest.json`; a dry run unless `write` is true, and it only reads those folders |
