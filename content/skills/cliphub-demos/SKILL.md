---
name: cliphub-demos
description: Download, verify and later delete the CS2 demos ClipHub records, only through ClipHub's harvester (its own Electron browser), for HLTV match demos and FACEIT room demos. Use when a ClipHub map needs its demo, or the user asks to download an HLTV or FACEIT demo ("baja la demo").
---

# ClipHub demos

Every demo comes from ClipHub's **harvester**, an Electron app in the cliphub monorepo
(`tools\hltv-harvester`). Its own browser window stays hidden and shows itself only when a Cloudflare
check or a FACEIT sign-in needs the user, who handles it there. Browser tabs are for reading pages; the
harvester is the one download path for HLTV and FACEIT demos. It runs on this PC: from the VPS the
HLTV pages load, but the demo CDN `r2-demos.hltv.org` answers demo downloads with a Cloudflare
challenge (checked on 29/11/2026), and Studio needs the demo here anyway.

## The stable build

ClipHub runs its own build of `main`, in a worktree that nobody works in:
`%USERPROFILE%\projects\cliphub-harvester` (detached at a commit of `origin/main`). The main
checkout builds whatever branch is checked out there, so it is never the one ClipHub launches. The
lineups sweeps (`short-sweep.sh` and `daily.sh` in `%USERPROFILE%\cliphub-hltv`) run this stable
build too.

- `<checkout>` is `%USERPROFILE%\projects\cliphub-harvester\tools\hltv-harvester`.
- `<electron.exe>` is `%USERPROFILE%\projects\cliphub-harvester\node_modules\electron\dist\electron.exe`.
- It is ready when, after `git -C %USERPROFILE%\projects\cliphub fetch --quiet origin`, its
  `HEAD` is the commit of `origin/main`, `<checkout>\dist\main.js` exists and some
  `<checkout>\dist\*.js` contains the mode's flag, `--refetch` for HLTV or `--faceit` for FACEIT
  (`Select-String -SimpleMatch -List`).

When a check fails, or the worktree is gone, build it again, in a run too; it takes under a minute.
Run pnpm from inside the worktree, so corepack picks the version its `package.json` names.
With Node 26 first in the PATH (`$env:PATH = "$env:LOCALAPPDATA\pnpm\bin;$env:PATH"`):

```powershell
$r = '%USERPROFILE%\projects\cliphub'; $h = '%USERPROFILE%\projects\cliphub-harvester'
git -C $r fetch --quiet origin
if (Test-Path $h) { git -C $h checkout --quiet --detach origin/main } else { git -C $r worktree add --detach $h origin/main }
Push-Location $h
pnpm install --frozen-lockfile --filter cliphub-hltv-harvester
pnpm --dir tools\hltv-harvester run build
Pop-Location
```

The same commands update it when the harvester changes on `main`. The worktree holds no edits, so
moving it to `origin/main` loses nothing; leave the main checkout `%USERPROFILE%\projects\cliphub`
as it is. When the build still fails, the demo stays pending: write `class=no_harvester` with the
failing step in the report, and go on with the maps whose demo is already on the PC.

## Run it

The output folder is always `%USERPROFILE%\cliphub-hltv\pov`, kept apart from the daily lineups
task's folders so its `prepare-hltv` never reads these archives. Run the harvester in the
background, because it can wait up to 30 minutes for the user on a check, and read the end of
`%USERPROFILE%\cliphub-hltv\pov\harvester.log` when it exits (exit 0 done, 1 a match or room
failed):

```powershell
# HLTV: every sidecar in pov\refetch
Start-Process -FilePath '<electron.exe>' -WorkingDirectory '<checkout>' -Wait -PassThru `
  -ArgumentList '.', '--refetch', '%USERPROFILE%\cliphub-hltv\pov\refetch', '--out', '%USERPROFILE%\cliphub-hltv\pov'
# FACEIT: rooms is a room id, a room link or a file of room ids
Start-Process -FilePath '<electron.exe>' -WorkingDirectory '<checkout>' -Wait -PassThru `
  -ArgumentList '.', '--faceit', '"<rooms>"', '--max', '2', '--out', '%USERPROFILE%\cliphub-hltv\pov'
```

## An HLTV demo

1. A series already in `%USERPROFILE%\cliphub-hltv\demos\<hltv_match_id>\` needs no download.
2. Take `demo_path` from `map.json`, or read the `/download/demo/<id>` link on the match page via the
   `browser` subagent (copy the link; opening it would start a browser download). A page with no demo
   link yet waits for the next run.
3. Write the sidecar `%USERPROFILE%\cliphub-hltv\pov\refetch\<hltv_match_id>.json`:
   ```json
   { "source": "hltv", "match_id": 2400495, "demo_path": "/download/demo/114152", "event": "", "played_at": "", "teams": [], "maps": [] }
   ```
4. Run the HLTV mode. The log shows `class=refetching`, then `class=done refetched=<n>`. One batch
   can fetch several matches: check each archive on its own, and the missing ones stay pending.
   A `download_failed` in the log, or a 7z that fails in step 5, leaves the map open with the
   reason in the report; the next run tries again.
5. In `%USERPROFILE%\cliphub-hltv`, extract with `7z x -y pov\downloads\<id>.rar -odemos\<id>`. Once
   7z has succeeded, delete `pov\downloads\<id>.rar`, `pov\downloads\<id>.json` and
   `pov\refetch\<id>.json`.
6. Pick the map's file: a Bo1 holds `<team>-vs-<team>-<map>.dem`, a series holds
   `<team>-vs-<team>-m<N>-<map>.dem`, where N is the map's `map_number`. Write its path to `demo` in
   `map.json`.

## A FACEIT demo

1. Run the FACEIT mode with the room id or link. A file such as
   `%USERPROFILE%\Documents\Traspaso-OpenBot-Claude-2026-11-26\Roles\cliphub\metrics\faceit-candidatos-rusos.json`
   works too. `--max` caps the downloads, and rooms already downloaded are skipped.
2. The demo lands as `%USERPROFILE%\cliphub-hltv\pov\faceit\<room id>-1-1.dem.zst` with a `.json`
   beside it. Keep both names: Studio reads the room, score and series from that `.json`.
3. The log ends with `class=done faceit_rooms=… downloaded=… failed=…`.
   - `class=faceit_needs_user`: FACEIT asked for a sign-in or a check in the harvester window. Report
     it and go on with other work.
   - `class=faceit_demo_gone`: the demo expired. Drop that candidate.
4. Verify it: `%USERPROFILE%\.claude\skills\faceit-demo-download\verify\verify.exe "<file>"`
   decompresses the whole file and checks the CS2 header. Then write the path to `demo` in
   `map.json`. Studio imports the `.dem.zst` as it is.

## Checks and challenges

A Cloudflare check, a CAPTCHA or a sign-in in the harvester window is the user's to solve there:
report it in one line and go on. Cookies, identity, settings and the network stay as they are.

A check on an HLTV results or match page in the `browser` subagent stops only that lookup. Report it
as a lookup that was blocked, because the demo download itself was never tried.

## Delete a demo

Only when the map's `map.json` is **done** (see the `pro-pov-pipeline` skill, The map record). The
match stays in Studio's library with its analysis.

- HLTV: the map's `.dem`, and its folder `demos\<hltv_match_id>\` when that was the last `.dem` in it.
- FACEIT: the `.dem.zst` and the `.json` beside it in `pov\faceit`.
