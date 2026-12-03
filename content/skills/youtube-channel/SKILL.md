---
name: youtube-channel
description: Publish to the ClipHub YouTube channel (@ClipHubRSN) through the YouTube Data API and YouTube Studio. Upload a Short or a long video on the channel's cadence with its title, description, tags and thumbnail, link a Short to its POV, verify its thumbnail, and read the channel's videos and views. Use when the user asks to upload or publish a video, for a YouTube title or description, or how the channel's videos are doing, and for the Publish step of the pro-pov-pipeline run.
---

# ClipHub YouTube channel

ClipHub (`@ClipHubRSN`, channel id `UCcvha4HPokxQYN3mcKccf4A`) posts CS2 videos in English: pro
players' full-map POVs and Shorts of their plays from HLTV and FACEIT matches, the user's own plays
(player `RSN`) and lineup Shorts. Every upload goes through this skill: `pro-pov-pipeline` makes
the POVs and Shorts, and `cs2-lineup-short` makes the lineup Shorts.

## Access

`yt.ts` (next to this file) talks to the YouTube Data API. Run it with `bun` from this folder:

| Command | Does |
|---|---|
| `bun yt.ts channel` | channel name, subscribers, videos, views |
| `bun yt.ts list [--limit 50] [--json]` | uploads newest first, private and scheduled ones included, with views, likes and length; `--json` adds tags, category and description |
| `bun yt.ts upload <video> ...` | dry run: validates and prints what it would publish and the slot it would take. `--yes` uploads |
| `bun yt.ts grid [--date <day>]` | the day's fixed slots and the video that took or is scheduled in each |
| `bun yt.ts cadence --kind short\|long` | `now <time>`, or the reasons and `next <time>` (exit code 3): the slot an upload would get |
| `bun yt.ts thumbnail <video id> <png>` | sets the thumbnail again; for a Short it then looks at the public image for up to 2 min (`thumbnail visible`, or `not visible` with exit code 5) |
| `bun yt.ts thumbcheck <short id>` | `custom` when the Short shows its own thumbnail, `frame` (exit code 5) when it shows a frame of the video |
| `bun yt.ts auth` | a new consent in the browser, after `invalid_grant` |

- The OAuth client and token live in `%USERPROFILE%\.cliphub-lineup-short\`, shared with
  `lineup-short`. Only `yt.ts` reads them; they stay out of every output, copy and commit.
- The token has the `youtube.upload` and `youtube.readonly` scopes. Editing a video after upload,
  playlists, Analytics and deleting happen in YouTube Studio via the `browser` subagent. A wider
  scope only when the user asks.
- Uploads always go through `yt.ts` (avoiding browser upload size limits).

## The cadence

`yt.ts upload --privacy public` places every video in the channel's fixed Madrid slots, one video
per slot (`bun yt.ts grid` prints them). When the current slot of its kind (Short up to 180 s, long
above) is free, the video goes public at once. Otherwise it is uploaded private and scheduled for
the next free slot, which then counts as taken. So a run uploads everything that is ready and each
video lands in its own slot. `published_at for the record` prints the moment it goes public.

It uploads nothing (exit code 4, `cadence: REFUSED`) when no slot is free in the next 4 days, or
12 uploads went out in the last 24 h. That video waits for a later run.

The time is always the one `yt.ts` picks: `--privacy public` and nothing else. `--publish-at` is
refused, and the ledger (`%USERPROFILE%\Videos\cliphub-youtube\uploads.jsonl`) is written only by
`yt.ts`. Why: on 2026-11-28 a run read the rule, decided "they are different players, so I can
upload the next one at once", and put 13 videos up between 10:02 and 10:17. Only the user publishes
outside the cadence: upload `--privacy private` and tell them.

## Publish from a run

The `pro-pov-pipeline` run uploads its own videos public without asking: the user approved it on
2026-11-24. Do these in order:

1. `bun yt.ts channel` answers. On `invalid_grant`, stop the whole run: the user runs
   `bun yt.ts auth`.
2. **Retries first.**
   - Every receipt (`*.youtube.json` in the map folders) whose `thumbnail` starts with `failed`
     gets one `bun yt.ts thumbnail <id> <png>`, and the result goes back into the receipt.
   - Every published Short with `related_linked: false` gets step 5 again.
   - A published Short with `related_linked: "no-pov"` whose map now has a POV `youtube_id` gets
     step 5 too (the user's decision of 30/11/2026: the 28/11 Shorts of bLitz, ryu and adamb went
     up before their POV). Setting the Related video is the only change made to it.
   - Every one with `thumbnail_checked: false` gets step 6 (`"lost"` gets nothing).
3. Take the ready maps that are not done, in the run's queue order. A map's POV goes up before its
   Shorts, because a Short links to its POV. A map without a POV marks its Shorts
   `related_linked: "no-pov"`. A Short with `youtube_skipped` stays off YouTube.
4. **Upload.** First the command without `--yes`, which checks the plan and prints the slot, then
   the same command with `--yes`:
   ```powershell
   bun yt.ts upload <mp4> --privacy public --title "<title>" --description-file <map folder>\pov.description.txt `
     --tags "<tags>" --thumbnail <png> --receipt <map folder>\pov.youtube.json --yes
   ```
   A Short uses `short-<round>.description.txt` and `short-<round>.youtube.json`. When the receipt
   already exists, that file is up: `yt.ts` answers `already uploaded`, and the run copies the id
   from the receipt into `map.json` (`--force` is the user's, in chat). A 5 to 6 GB POV
   takes a while: run it in the background and wait for it. Copy into `map.json` the `youtube_id`
   and, as `published_at`, the exact time the command prints as `published_at for the record`.
   Exit code 4 means the video stays ready for a later run. For a Short the command also waits up
   to 2 min until YouTube shows the thumbnail. A scheduled Short may answer
   `set, unchecked until <time>`, which is not a failure.
5. **The Short's Related video**, in YouTube Studio (the API cannot set it). See below.
6. **The Short's thumbnail check**, in YouTube Studio and with `thumbcheck`. See below.
7. `bun yt.ts list --limit 5` shows the video `public` or `scheduled <time>`. Note its title and
   `youtu.be` link for the report.

## In YouTube Studio

These go through the `browser` subagent. Always check that the signed-in account is ClipHub's
(`@ClipHubRSN`) before changing anything; if YouTube Studio is signed out, pause and ask the user to
sign in in the browser pane.

- **Related video** (a Short): open `https://studio.youtube.com/video/<short id>/edit`, click the
  «Vídeo relacionado» box (bottom of the right column, «Ninguno»), and pick the map's POV in «Elegir
  un vídeo específico» (newest first). Check that the box now names the POV, click «Guardar» and
  wait for «Se han guardado los cambios». Mark `related_linked: true`.
- **Game** (every upload, Short or POV, in the same visit): «Mostrar más», Categoría `Videojuegos`,
  «Título del juego» `Counter-Strike 2` (the `Counter-Strike 2 2023` entry), «Guardar». Without it
  YouTube labels the video `Counter-Strike: Global Offensive (2012)`. Pick the `Counter-Strike 2 2023`
  entry with a real UI pointer click, never a click dispatched from page JavaScript: on
  2026-11-29, 23 Shorts showed the game right after a JS click and save, and lost it on reload. In
  the same visit set «Idioma del vídeo» and «Idioma del título y de la descripción» to `Inglés` when
  they say «Seleccionar». Then reload the edit page: only when it shows `Videojuegos`,
  `Counter-Strike 2` and both languages `Inglés`, mark `game_set: true`. A clip of CS:GO footage keeps
  CS:GO, and a video of another game or no game never gets `Counter-Strike 2`.
- **Thumbnail** (a Short): reload the edit page and look at the «Miniatura» box. It must show the
  thumbnail you made. When it shows a frame of the video, run `bun yt.ts thumbnail <short id> <png>`
  (it sets the image and looks again for 2 min); after three tries it waits for the next run, and
  the report says so. Then `bun yt.ts thumbcheck <short id>` decides: mark
  `thumbnail_checked: true` only after it prints `custom`. On `frame` the mark stays `false` and
  the PNG stays on disk. A Short scheduled for later is checked in the first run after its
  `published_at`. A published Short with `thumbnail_checked: false` whose PNG is gone gets
  `"thumbnail_checked": "lost"`, one line in the report, and no new thumbnail.

## Publish from chat

Anything the user asks for in chat (a one-off clip, a lineup Short) is uploaded only after their
yes:

1. Find the video. For a ClipHub Studio render, `list_videos` or `list_all_videos` give the file,
   and `publish_copy` gives a draft title, description and tags to rewrite with the rules below.
2. Check it with `ffprobe` from `%APPDATA%\cliphub-studio\tools\ffmpeg`: length, size, and a Short
   is vertical 1080x1920.
3. Make the thumbnail with the `cliphub-miniaturas` skill. A Short never gets a 16:9 image.
4. Write the copy, then the dry run, and show the user its output with the slot it chose. Add
   `--paid-placement` only when the video shows an affiliate or sponsor banner.
5. After the user says yes to that title, that video and that slot, run the same command with
   `--yes`, then verify as in steps 5 to 7 above and give the user the `youtu.be` link.

## Titles

Every word a viewer reads is English: title, description, tags, thumbnail and the text drawn into
the video. Every fact in a title or thumbnail (kills, K-D, clutch, ace, score) comes from that
video's demo or its HLTV match page. Names are spelled as HLTV does (`ropz`, `Vitality`, `FURIA`,
`MOUZ`). The API allows 100 characters and no `<` or `>`. The evidence for each rule is in
`research/reports/Algoritmo y títulos CS2 YouTube.md` (rule ids T, S, H, M, C, A, P).

- **Pro play Short**: `{player} {HOOK} on {Map} vs {Opponent} {emoji} #cs2 #{player}`, 35 to 70
  characters; drop the map, then the opponent, when it runs long. `{HOOK}` is an uppercase tag the
  demo proves (`ACE`, `4K`, `1v3`, `CLUTCH`) with a story verb in Title Case (`Wins a 1v2 CLUTCH`,
  `Holds B Alone`), or the verb alone. A Short title tells the play as a story, without a question
  mark, the round number, the date, a rating, "POV kills", "FACEIT" for a pro match or the old
  `CS2 |` prefix.
- **Pro POV**: `{player} {Map} POV ({K}-{D}) | {Team} vs {Opponent} | {Event} CS2 with INPUTS`,
  such as `EliGE Mirage POV (22-16) | Liquid vs G2 | PGL Major 2026 CS2 with INPUTS`; up to 100
  characters, no hashtags, no date. The event keeps the words people search (`PGL Major 2026`,
  `BLAST Rivals 2026 S2`). When it runs long, drop the opponent; `CS2`, the map and the event stay.
  A role (`AWPer`, `A Anchor`) goes inside the brackets, `(AWPer, 22-16)`, only when HLTV,
  Liquipedia or Studio's `player_positions` for that demo prove it. The hook goes on the thumbnail,
  not in a long title. With a negative K-D, the K-D stays out.
- ` with INPUTS` (the Focus HUD shows the keys) becomes ` with INPUTS & COMMs` only when the video
  carries the match's team voice chat. Shorts carry neither.
- **FACEIT POV**: `{player} CS2 {Map} POV ({K}-{D}) | {ELO} ELO FACEIT with INPUTS & COMMs`, such
  as `donk CS2 Cache POV (24-4) | 5299 ELO FACEIT with INPUTS & COMMs`.
- **FACEIT Short**: `{player} ({ELO} ELO) {HOOK story} on {Map} {emoji} #cs2 #{player}`, up to 80
  characters; shorten the story, then drop the map, and keep the ELO.
- The ELO is `faceit_player`'s `elo` on the day the copy is written, saved in `map.json`. A player
  under 3,500 ELO (StRoGo) gets `FACEIT Match on {Map}` and no ELO.
- **Own play Short** (player `RSN`): `CS2 | RSN | <hook> #cs2 #<map>`.
- Lineup Shorts take their titles from the `cs2-lineup-short` skill; insert the Discord line below
  as the second line of the description before uploading.

## Description, tags and settings

Each description is written for its video. The first line says who, what play, which map, which
opponent and event, in under 100 characters; the second is always the Discord line; the next gives
that video's demo numbers in new words. Only the Discord line and the disclaimer repeat from video
to video. No `<` or `>`, no tag lists.

The Discord line, on every upload (long videos, Shorts and lineup Shorts):
`Join the ClipHub Discord for more pro CS2 clips and POVs: https://discord.gg/4vggq8Udku`

Pro play Short:

```text
{player} {one-sentence play from the demo} in round {round} of {team} vs {opponent} on {Map}, {event} ({match date}).
Join the ClipHub Discord for more pro CS2 clips and POVs: https://discord.gg/4vggq8Udku
{player} finished the map {K}-{D} with {ADR} ADR. Rendered from the match demo with ClipHub Studio.
Full match: {HLTV match URL}
Unofficial fan channel, not affiliated with {player}, {team} or {organizer}.
#cs2 #{player} #{team}
```

Pro POV, with a chapter per round (the first at `00:00`, ascending, 10 s or more apart):

```text
{player} POV on {Map}: {team} vs {opponent}, {event} {stage} ({match date}). Final score {score}, {player} {K}-{D}.
Join the ClipHub Discord for more pro CS2 clips and POVs: https://discord.gg/4vggq8Udku
{Two or three sentences from the demo: best rounds, clutches and multikills with their round numbers.}

00:00 Round 1 (pistol)
{mm:ss} Round {n}{ - 3K | 1v2 clutch | side switch, when it applies}

Full match: {HLTV match URL}
Unofficial fan channel, not affiliated with {player}, {team} or {organizer}.
#cs2 #{player} #{team}
```

- **Hashtags**: `#cs2 #{player}` at the end of a Short title and `#cs2 #{player} #{team}` at the
  end of every description. A vertical video up to 3 min is a Short already, so no `#shorts`.
- **Tags**: 6 to 12, up to 300 characters, with the spellings people type:
  `{player}, {real name}, Team {team}, {team}, {opponent}, {map}, de_{map}, {event}, cs2, counter strike 2`,
  plus `cs2 pov` on a POV or `cs2 highlights` on a Short.
- **Settings** `yt.ts` sets: category 20 (Gaming), language `en`, not made for kids, no synthetic
  media, paid placement declared (`--paid-placement` only with a banner). Studio's upload defaults
  are a channel setting: changing them needs the user.
- Music in a video is ClipHub's own tracks or none; CS2 music kits and MVP anthems stay muted.
- A published video's description changes only when the user asks.

## Limits and errors

- `invalid_grant`: stop and ask the user to run `bun yt.ts auth`.
- `uploadLimitExceeded`: upload nothing for 24 h and tell the user; preparing goes on.
- `quotaExceeded`: upload nothing until midnight Pacific time; preparing goes on.
- YouTube says the daily limit of custom thumbnails is reached: upload no new video until a
  thumbnail retry works.
- A strike or a policy warning on the channel: stop every upload and tell the user.
- A thumbnail `failed` or a Related video not set: the video is up and stays up; the next run
  retries it. A published video is never deleted to upload it again.
- None of these is retried in a loop.
- Judge a video at 28 days: a Short by engaged views and «Viewed (vs. swiped away)», a long video by
  views and average view duration. Those numbers are only in YouTube Studio's Analytics.
