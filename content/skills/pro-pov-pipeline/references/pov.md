# Record a POV

The POV is the whole map from one player's view, 16:9, recorded by ClipHub Studio. Every event map
gets one, as does the day's first FACEIT pick and a map the user asks for in chat. Record it after `parsed`
(Prepare step 3) and before the Shorts, because a job runs one capture or render at a time and
refuses the next with a 409.

## Plan it

`plan_full_demo` for the job with:

| Option | Value | Why |
|---|---|---|
| `hud` | `"focus"` | the Focus HUD shows the player's keys: the title's `with INPUTS` |
| `hud_portrait` | `players\<player>.png` | the player's HLTV photo on the HUD card |
| `team_voices` | `true` for a FACEIT match, `false` for an event map | FACEIT demos can carry the team's voice chat |
| `overlay_source` | `"faceit"` for a FACEIT match, else `"professional"` | |
| `cliphub_radar` | `true` | ClipHub's radar shows where each grenade flies and lands; CS2's prints zone names in this PC's Spanish |
| `win_probability`, `round_win_banner` | `true` | |
| `subscribe_button` | `true` | the SUBSCRIBE banner, twice, bottom right, with the kit's logo and the name `ClipHub` |
| `sponsor_bumper` | `%USERPROFILE%\Videos\cliphub-100subs-bumper-v3\cliphub-100subs-giveaway-bumper-v3.mp4` | the user's 5.4 s clip after round 2 (weekly skin giveaways at 100 subscribers), only this clip and only as `sponsor_bumper`; the user swaps it |
| `pro_settings` | the lowercase id from `list_pro_settings`, only when needed (below) | the POV as the player plays it |

Then read the plan's summary:

- It ends with «Con el radar de SocialPro Studio en lugar del de CS2.». Without that line, plan again; a
  summary that still lacks it goes to the user.
- **The player's own settings**: when the player is in `list_pro_settings` (donk, s1mple, m0NESY,
  w0nderful, EliGE, ropz, ZywOo and others), the summary says «Graba con la configuración de
  {player}». When it does not, plan again with `pro_settings: "<id>"`. A player who is not in that
  list records at 1920x1080; another player's settings never stand in.
- **Voices**: when the plan's `voice_status` says a FACEIT demo has the team's voices in the video,
  the title ends `with INPUTS & COMMs`; when it has none, plan again with `team_voices: false` and
  the title ends `with INPUTS`.
- **Brand kit**: before the first POV of a run, `get_brand_kit`. When `channel_name` is not
  `ClipHub`, `save_brand_kit` with `channel_name: "ClipHub"` and the logo
  `landing/public/brand/cliphub-icon.jpg` of the cliphub repo.
- A missing bumper file, or a Studio that refuses `subscribe_button` as unknown: plan without it,
  record anyway and say so in the report.

## Render it

`render_full_demo` with the `plan_hash`. In a scheduled run, only with `studio_status` showing
`auto_approve_starts=true`; an answer of `needs_approval` leaves the POV pending, with the reason in
the report. In chat, an approval goes to the user.

`wait_for_job` with the returned variant until it stops running (a 29 min map takes about 12 min of
capture and 8 min of render), then `list_videos` gives the MP4. A `detected frozen frames` warning
is FFmpeg's freezedetect: in a POV it is usually the player holding an angle or defusing. Tile one
frame per second of a flagged stretch and look: in real footage the clock and the keys move.

## Chapters

The chapters come from the render's own timeline, which already counts the bumper after round 2:

```powershell
$data = "$env:APPDATA\cliphub-studio\data"
$rev = (Get-Content -Raw "$data\jobs\<job id>\renders\gameplay-pov-60\status.json" | ConvertFrom-Json).artifact_prefix
$doc = Get-Content -Raw "$data\$rev\full-demo-effective.json" | ConvertFrom-Json
$fps = $doc.clock.output_fps
$rounds = $doc.timeline | Where-Object role -eq 'round'
$rounds | ForEach-Object { '{0} Round {1}' -f [timespan]::FromSeconds([math]::Floor($_.start_frame / $fps)).ToString('mm\:ss'), ($_.source_ref -replace '.*?(\d+)$', '$1') }
'ends at {0:N1} s' -f ($rounds[-1].end_frame / $fps)
```

Use `h\:mm\:ss` for a POV over an hour. The end time must match the MP4's length (`ffprobe`). Add
the notes (pistol, side switch, 3K, clutch) from `full_demo_rounds`, `list_moments` and
`get_round`.

## Then

- Thumbnail: `cliphub-miniaturas`, format `pov`, with `--play` and `--extras inputs` (or `comms`).
- Copy: `youtube-channel`, the Pro POV or FACEIT POV title and the POV description with its
  chapters, in `pov.description.txt`; title and tags in `map.json`.
- The POV goes up before its map's Shorts (`youtube-channel`, Publish from a run).
