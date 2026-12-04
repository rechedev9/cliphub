---
name: pro-pov-pipeline
description: The @ClipHubRSN production run. It turns pro CS2 maps from the followed event on HLTV, and pros' FACEIT matches, into full-map POVs and linked Shorts recorded in ClipHub Studio, and publishes them on the YouTube cadence. Use for scheduled runs, or when the user asks for a pro's or an event's POVs or Shorts, FACEIT games, or a Short to do again.
---

# Pro POV pipeline

Each event map becomes:

- a **POV**: the whole map from its MVP's view, 16:9;
- a **Short** of that player's best play on the map, 9:16, cut by `short-cut.ts` (next to this
  file), which names the POV as its Related video.

Other skills do their part, and this skill says when:

| Part | Skill |
|---|---|
| downloading, verifying and deleting the demo | `cliphub-demos` |
| thumbnails and player portraits | `cliphub-miniaturas` |
| titles, descriptions, the upload and the YouTube Studio steps | `youtube-channel` |

The files in `references\` are read when a step names them: `map-record.md` (`map.json` and the
map's states), `followed.md` (events, players and FACEIT players), `day-plan.md` (the event's daily
plan) and `pov.md` (recording a POV).

HLTV pages, FACEIT lookups and YouTube Studio go through the `browser` subagent (checking that the
signed-in account is ClipHub's before editing YouTube Studio). Thumbnail bases are generated
natively with the `image-generator` subagent, all thumbnails are composed and exported in
PhotoCraft (`photocraft` MCP / `photocraft-cli`, see `cliphub-miniaturas`), and creative video
post-production (multi-demo compilations, color grading, keyframe zooms, custom titles and audio
ducking beyond `short-cut.ts`) uses FilmCraft (`filmcraft` MCP / `filmcraft-cli`, while ClipHub
Studio remains the capture and base render engine for CS2 POVs and Shorts).

## Rules

- **English on screen**: every word a viewer reads, including what Studio draws into the video
  (HUD, radar, badges, cards). Prepare step 5 says which options keep it so.
- **Proven facts**: every fact in a title, description or thumbnail comes from the demo
  (`get_match`, `full_demo_rounds`, `list_moments`, `get_round`) or the HLTV match page.
- **An event map's player is its MVP**: the highest Rating 3.0 in that map's own HLTV stats table,
  either team, ties to more kills. The rating only picks the player; it appears nowhere.
- **One Short per event map and per FACEIT match**, its best play, to stay under YouTube's uploads
  per 24 h. A followed player's map gets 1 to 3, from different rounds.
- **The Short look**: the clean edit (`kill_effect: "clean"`), the kills straight through with no
  victim replay, the vertical HUD without keys. Its call to action is the translucent subscribe
  card `short-cut.ts` draws and the Discord line of its description; the match stats card stays off.
- **Published stays published**: a video on YouTube is never deleted to upload it again, and one
  play is published once. The exception is a `redo` the user orders (A Short to do again).
- **`map.json` is the only state**. The monorepo's `cliphub-content` server is not used by this flow.

## What gets made

The user's decision of 30/11/2026: no algorithm rules choose what is made. Every map played in the
followed event gets its POV and its Short; no map is left out for its teams, its stats or a daily
quota, and no video is held back for a quota. The slot of each upload is `yt.ts`'s
(`youtube-channel`, The cadence): a video `yt.ts` cannot place yet (code 4) waits for a later run.

- **Event maps**: the POV of the map's MVP, then one Short of the MVP's best play on that map,
  whose Related video is that POV. `skipped` on an event POV only records a failure (When something
  fails), never a choice.
- **FACEIT**: up to 3 maps a Madrid day, each with its Short; the day's first FACEIT pick (donk's
  slot) also gets a POV.
- **Upload order** when several are ready: `redo` Shorts, then event maps oldest first (each POV
  before its Short), then FACEIT.

## A run

When run on a recurring schedule (e.g. every 30 minutes via `/schedule`) with nobody to answer:
decide and publish â€” thumbnails, copy and plays need no approval, and the user corrects afterwards.
A missing permission, sign-in or check leaves that step pending, with its reason in the report,
while the independent work goes on.

0. **Lock.** `%USERPROFILE%\Documents\Traspaso-OpenBot-Claude-2026-11-26\Roles\cliphub\metrics\pro-pov.lock`
   holds the start time (ISO). If it exists and is under 150 minutes old, another run is working:
   end with the single line Â«Sin novedadesÂ». Otherwise write it now, and delete it at the end, also
   when the run ends on a block. A chat session that records or uploads in this flow takes the same
   lock.
1. **Studio first.** `studio_status`. When it answers that Studio is not running, open it yourself
   (the user's decision of 30/11/2026: the task runs from 00:00 to 08:00, while the user sleeps, and
   the user closes Studio by day): `Start-Process "$env:LOCALAPPDATA\Programs\ClipHub Studio
   Local\ClipHub Studio.exe"`, then ask `studio_status` again every 15 s for up to 3 min. A cold
   start can fail with `[boot] failed: ... timed out waiting for .../healthz` at the end of
   `%APPDATA%\cliphub-studio\studio.log` (seen 30/11, the second start worked): then end every
   `ClipHub Studio` and `zv-orchestrator` process and open it once more. Leave Studio open when the
   run ends. When Studio is still closed after that, cannot capture or lacks
   `auto_approve_starts=true`, this run records, renders and cleans nothing in Studio, and does
   everything else: Watch, demos, Publish and its retries. If the exact same Studio block was
   already reported in the previous run and nothing else changes in this run, end with Â«Sin
   novedadesÂ». A new or changed block opens the report in one line, with what the user has to do
   (open or update Studio, or turn on its automatic approval).
2. **Watch** the followed event for new maps.
3. **Publish** every ready video (`youtube-channel`, Publish from a run).
4. **Clean up** every done map.
5. **Loop**: Prepare the next map in the queue, Publish it, Clean it up, Watch again. Stop when no
   map can be prepared: the queue is empty, every open map waits for a demo, Studio is blocked, or
   the user is playing CS2.
6. **Report** in Spanish, briefly and without dashes: the videos published with their links, the
   day's plan when you wrote or changed it, the queue and the blocks, keeping lookup, download and
   recording apart. With no work and no new block, the report is the single line Â«Sin novedadesÂ».
   Delete the lock.

Major matches start between 05:00 and 13:00 Madrid and end by about 16:00, and each demo is on HLTV
about 30 minutes after its map. A map takes 45 to 60 minutes here, so the loop works the backlog
off overnight and the 30-minute tick catches each new demo soon after it appears.

## The queue

1. A map with a `redo` Short that has no `youtube_id`, FACEIT maps first.
2. The event's maps, oldest first by `match_time` and `map_number`, so a backlog goes out before
   new maps. Every finished match of the event has its folder.
3. FACEIT: while fewer than 3 FACEIT maps were prepared today (Madrid), a FACEIT match (Prepare
   step 1). No candidate or no demo leaves that slot empty today.
4. While a followed event is within its dates (`references\followed.md`), nothing else is prepared.
5. After the event, the followed players' maps by `date`, plus the daily FACEIT matches.

A map with `skipped` waits until its reason is gone (for example HLAE was updated).

## Watch

Only while a followed event is within its dates, plus 2 days for late demos.

1. Today's plan is `%USERPROFILE%\Videos\cliphub-youtube\plan-<YYYY-MM-DD>.json`. When it is missing
   and today's first match has started, write it as `references\day-plan.md` says.
2. Open the parent event page and, for each stage that has started,
   `https://www.hltv.org/results?event=<stage id>`.
3. For every finished match of the event, open its page. Each map played with no folder yet
   gets one, with a `map.json` (`references\map-record.md`) holding what the page gives: `source`,
   `match_url`, `match_time`, `map_number`, `demo_path`, `event` (the parent event's name), `stage`
   (the stage and Swiss or playoff round, in English), `date`, the map's MVP (`player` as HLTV writes
   the nick, `hltv_player_id`, `rating`, `kills`, `deaths`, `adr`), `team`, `opponent`, `score` and
   `result`. A page with no stats table yet waits for the next run.
4. A missing portrait for the MVP: `cliphub-miniaturas`.
5. The report says how many maps were added.

A Cloudflare check on a results or match page stops only that lookup (`cliphub-demos`, Checks and
challenges).

## Prepare a map

Capture opens CS2 full screen. Before each map, see whether `cs2.exe` runs and how it started:
`Get-CimInstance Win32_Process -Filter "Name='cs2.exe'" | select ProcessId,CreationDate,ParentProcessId,CommandLine`,
plus the parent's name.

- **Left over from a capture**: its command line has `-insecure` or its parent is HLAE or ClipHub
  Studio, and `studio_status` shows no capture or render running. Close it (`Stop-Process -Id <pid>`),
  wait until it is gone, note it in the report and go on.
- **Anything else** (started from Steam, no `-insecure`): the user is playing. Leave it open and
  prepare nothing more.

Recording and rendering need `studio_status` with Studio open, capture available and, in a
scheduled run, `auto_approve_starts=true`. An answer of `needs_approval` in a run leaves that step
pending; in chat, the approval goes to the user.

1. **Pick the map**: the first open map in the queue. With none open and no followed event within
   its dates, `list_pro_matches` with the followed player's team and `days: 30`; the candidates are
   the newest match of each map name, and the newest one with no folder is next.
   **A FACEIT match**: `faceit_matches` (limit 20) for each followed FACEIT player
   (`references\followed.md`). A candidate has a hook (ADR 130 or more, kills at least twice the
   deaths, or 35 kills or more) and no `faceit-<match id>-<map>` folder.
   - The day's first FACEIT slot is donk's: his newest candidate; with none, his match with the
     highest ADR since his last folder. Only when he played none does that slot go to another player.
   - The other two slots go to the player whose last FACEIT folder is oldest (a player with none
     first, in table order), with that player's newest candidate, never the same player twice in a
     day. A candidate whose demo is already in `%USERPROFILE%\cliphub-hltv\pov\faceit` comes first
     (see `metrics\faceit-candidatos-rusos.json`).
   - Create its folder and `map.json` from that row, with the `elo` from `faceit_player <nick>`.
2. **Demo**: `cliphub-demos`.
3. **Import**: `import_demo` (the path; tags: the event, both teams, the player's nick),
   `wait_for_demo`, `get_match` for the player's row (an event map: find the `map.json` nick and
   write its SteamID64 to `steamid`), `create_job` with the demo id and the SteamID64, then
   `wait_for_job` until `parsed`. Fill the rest of `map.json` from `get_match` and the match page.
4. **POV**, for every event map and the day's first FACEIT pick (What gets made): `references\pov.md`.
5. **Short**, after the POV render, or right after `parsed` for a map without a POV.
   - `list_moments` for the job. An event map or a FACEIT match: the best play with a score of 0.6
     or more. A followed player's map: that play plus up to 2 more of 0.75 or more, from other rounds.
   - For each play, one `generate_short` with `segment_ids: [<id>]`, `format: "short-9x16"`,
     `kill_effect: "clean"`, `transition: "cut"`, `pre_roll_seconds: 3`, `victim_replay: false`,
     `overlay_language: "en"`, `vertical_hud: true`, `vertical_hud_theme: "focus"`,
     `play_badges: true`, `win_probability: true`, `stats_card: false`, `subscribe_banner: false`,
     and no music, intro, outro or hook text (`short-cut.ts` draws the hook and the subscribe card).
   - `overlay_language` defaults to Spanish: without `"en"` Studio writes the HUD, the badges and the
     win chance as RONDA, GANADO and PROB. DE VICTORIA. Never send those three without it.
   - `wait_for_job` with the variant, take the MP4 from `list_videos` and check its length with
     `ffprobe` (in `%APPDATA%\cliphub-studio\tools\ffmpeg\<version>\...\bin`): 45 s at most, and a
     short play stays short. Look at a one-frame-per-second tile: a slowed replay of the enemy's
     view, or a word on screen that is not English (names aside), means the options were wrong, so
     render it again.
6. **The Short edit** (below).
7. **Thumbnails** for the POV and each Short: `cliphub-miniaturas`.
8. **Copy** with `youtube-channel` (Titles; Description, tags and settings): titles and tags in
   `map.json`, each description in `pov.description.txt` or `short-<round>.description.txt`.

## The Short edit

The file that goes up is the render cut by `short-cut.ts`. Viewers watch 3 to 10 s of a Short, so it
starts on the action: 1.5 s before its first kill, the play as a gold hook for the first 1.6 s, no
dead time between kills, and the end 1.5 s after the last kill under the subscribe card.

1. Tile the render at 4 frames per second (`fps=4,scale=216:-1,tile=8x<rows>`) and read from the
   kill feed the second each kill of the play appears.
2. Choose the stretches to keep, in seconds of the render:
   - the first starts 1.5 s before the first kill (at 0 when the render has less);
   - the last ends 1.5 s after the last kill, or after the defuse or plant that wins the round when
     the play ends on one; a render that ends on Studio's match stats card ends before that card;
   - when 4 s or more pass between two kills with no shot, drop the middle: keep 1 s after the
     earlier kill and 1.5 s before the next one.
3. Write the hook: the play in 4 words or fewer, in capitals, each word proved by the demo
   (`list_moments`, `get_round`), such as `1V2 KNIFE FINISH`, `2 USP HEADSHOTS`, `ACE AT B DOORS`.
4. `bun short-cut.ts --in <render>.mp4 --keep "<a-b[,c-d]>" --hook "<HOOK>" --out <render>-cut.mp4`
   from this skill's folder. It draws the hook in gold for the first 1.6 s and the translucent
   subscribe card (the channel's current avatar, `ClipHub`, SUBSCRIBE) over the last 1.5 s; HUD,
   kill feed, badges and audio stay.
5. Tile the cut file at 4 frames per second and look: the hook reads, the first kill comes within
   2 s, every kill of the play is there, the subscribe card shows only after the last kill without
   covering the play badge, and no frame shows MATCH STATS. When one fails, cut again with other
   stretches; a Short showing the match stats card is never uploaded.
6. In the Short's entry of `map.json`: `"video"` is the cut file, plus `"cut"` (the `--keep` value),
   `"hook"` and `"pre_roll_s": 1.5`.

## Clean up

A map is cleaned only when it is **done** (`references\map-record.md`) and every receipt's
`thumbnail` is a success: a `failed` thumbnail, or a Short without `thumbnail_checked: true`, still
needs its PNG. Right before deleting a Short's thumbnail PNG, run `bun yt.ts thumbcheck <short id>`
once more: on `frame`, set `thumbnail_checked: false`, keep the PNG and leave that map.

1. In Studio, `delete_video` for the POV and each Short (job, variant and name from `list_videos`),
   then `delete_captures` for the job, which frees the kept CS2 recordings. Both need
   `studio_status` with `auto_approve_deletes=true`; without it, the Studio part waits.
2. Delete the map folder's thumbnails and Gemini backgrounds (every `*.png` and `*.jpg`). `map.json`,
   the `*.description.txt` files and the `*.youtube.json` receipts stay: they are the map's record.
3. Delete the demo: `cliphub-demos`, Delete a demo.
4. Write `"cleaned_at"` (ISO time) to `map.json` and clear its `video` and `thumbnail` paths.

## A Short to do again

A Short with `redo` was public and the user had it deleted (on 2026-11-28, the 8 Shorts one run
uploaded within 10 minutes). The same play goes up again; the first upload no longer exists, so it
is not a duplicate. Only the user orders a `redo`.

- **Queue**: first, before every other map, FACEIT maps first.
- **The POV stays as it is**: a POV with a `youtube_id` is published, and a `skipped` POV stays
  skipped.
- **Prepare**: `cliphub-demos` puts the demo back at its `demo` path. Then Prepare step 5 for that
  Short's `segment` only, on the map's `job_id` when `list_moments` still answers for it (otherwise
  step 3 first, with the new ids). The entry's `cut`, `hook` and `note` say how the first one was
  made: use the same `generate_short` options and hook, and check the stretches on the new render's
  tile, because a new render may not start at the same second.
- **Thumbnail and copy are done**: the PNG, title, tags and description file are in the folder.
- **Publish** as any Short: a free Short slot, the Related video (the map's `pov.youtube_id`;
  `"no-pov"` until the POV is up, then linked) and the thumbnail check. It goes up before the day's other Shorts of its source
  and is never dropped: one without a slot waits for the next day's first free slots. `redo` stays
  in the entry as the record.
- **The demo cannot come back** (`faceit_demo_gone`, or HLTV has no demo link any more): write
  `"youtube_skipped": "demo gone"` on the Short and say it in the report.

## When something fails

| Failure | Do |
|---|---|
| Capture or render fails | One retry with `retry_video`; if it fails again, write `skipped` with the error and tell the user |
| HLAE hook crash (`Error - AfxHookSource2`) | `skipped` with the reason; the map resumes once HLAE is updated (`cs2-build-watch` reports CS2 and HLAE releases) |
| Studio closed, no capture or no automatic approval | A run, step 1 |
| A demo that will not come | `cliphub-demos` |
| `invalid_grant`, upload limits, quota, a strike | `youtube-channel`, Limits and errors |
| FACEIT or YouTube Studio signed out in the browser pane | In a run, that step waits and the report says so; in chat, ask the user to sign in in the browser pane |
