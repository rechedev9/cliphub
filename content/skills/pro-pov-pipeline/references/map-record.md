# The map record

Each map has a folder `%USERPROFILE%\Videos\cliphub-youtube\<hltv_match_id>-<map>\` (a FACEIT
match: `faceit-<match id>-<map>`, with the room id `1-<uuid>`). Its `map.json` is the one record of
how far the map got. Next to it sit the thumbnails, the description files and the upload receipts.
Write each field as soon as its step is done, so a run that stops resumes where it stopped.

```json
{
  "player": "ropz", "hltv_match_id": 2400204, "map": "mirage",
  "match_url": "https://www.hltv.org/matches/2400204/vitality-vs-mouz-blast-rivals-2026-season-2",
  "event": "BLAST Rivals 2026 Season 2", "stage": "Quarter-final", "date": "2026-11-13",
  "team": "Vitality", "opponent": "MOUZ", "score": "8-13", "result": "loss",
  "kills": 19, "deaths": 14, "adr": 95,
  "demo": "%USERPROFILE%\\cliphub-hltv\\demos\\2400204\\vitality-vs-mouz-m1-mirage.dem",
  "job_id": "2eaa0988-9cb7-4095-9af8-4a3c13775324",
  "pov": { "video": "", "thumbnail": "", "title": "", "tags": "", "youtube_id": "", "published_at": "" },
  "shorts": [
    { "segment": "seg-006", "round": 6, "play": "1v2 retake on A: wallbang on PR, Spinx, defuse",
      "video": "", "thumbnail": "", "title": "", "tags": "", "youtube_id": "", "published_at": "",
      "related_linked": false, "thumbnail_checked": false }
  ]
}
```

- `player` is the HLTV nick (the FACEIT nick when there is no HLTV page). `team` is the player's
  team and `score` is that team's rounds first.
- An event map also has `"source": "event"`, `"match_time"` (the HLTV start, ISO with offset),
  `"map_number"` (its place in the series), `"demo_path"` (the page's `/download/demo/<id>` link),
  `"hltv_player_id"`, `"rating"` and, once imported, `"steamid"` from `get_match`.
- A FACEIT match has `"source": "faceit"`, `"faceit_match_id"`, `"room_url"`, `"finished"` (the
  day it ended), `"steamid"` and `"hs_pct"`, all from `faceit_matches`, plus `"elo"`: the
  player's `faceit_player` ELO on the day the copy is written. Its `team` and `opponent` are the
  room's team names, which never go in a title.
- A Short's entry gains `"cut"` (the `--keep` value), `"hook"` and `"pre_roll_s": 1.5` from The
  Short edit, and `"game_set": true` once Studio shows Counter-Strike 2.
- `"pov": { "skipped": "<reason>" }`: the POV failed for that reason (or, on a FACEIT map, it is not
  the day's first pick). Since 30/11/2026 an event map is never left without a POV by choice: an older
  skip that chose (`"cadence"`, `"manual"`, a hook that fell short) on an event map with no POV
  `youtube_id` and no `cleaned_at` is cleared, and the map goes back to the queue. A Short already
  published keeps its video; once the POV is up, its `"no-pov"` gets the Related video
  (`youtube-channel`, Retries).
- `"youtube_skipped": "<reason>"` on a Short: it is published nowhere.
- `"skipped": { "at", "reason" }` on the map: a failure set it aside until the reason is gone.
- `"redo": { "at", "reason", "deleted_youtube_id" }` on a Short: the user had its upload deleted
  and the same play goes up again (see A Short to do again in the skill).
- `"cleaned_at"`: the map's files were deleted.

## States

| State | When |
|---|---|
| **open** | it has a folder and is not ready |
| **ready** | the POV and every Short have `video`, `thumbnail`, `title`, `tags` and a description file; a video that already has a `youtube_id` needs none of them |
| **done** | every `youtube_id` is filled and every Short has `related_linked: true` (or `"no-pov"` while the POV has no `youtube_id`) and `thumbnail_checked: true` (or `"lost"`); a POV with `skipped` and a Short with `youtube_skipped` need none of these |
| **cleaned** | `cleaned_at` is set |
