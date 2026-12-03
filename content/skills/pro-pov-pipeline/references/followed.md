# What the channel follows

A row is added or removed only when the user names it.

## Followed events

| Event | HLTV parent event | Dates (Madrid) | Maps |
|---|---|---|---|
| PGL Major Singapore 2026 | https://www.hltv.org/events/8302/pgl-major-singapore-2026 | 2026-11-24 to 2026-12-13, inclusive | every map of every match |

Its stages have their own ids: Stage 1 is 9303 (24 to 27/11), Stage 2 is 9304 (28/11 to 1/12), and
the playoffs (2 to 13/12) are under the parent id 8302. The parent page lists them all.

While an event is within its dates, plus 2 days for late demos, it is the run's target. After the
last one ends, the run goes back to the followed players below.

## Followed players

| Player | SteamID64 | Team | HLTV | Portrait |
|---|---|---|---|---|
| ropz | 76561197991272318 | Vitality | https://www.hltv.org/player/11816/ropz | `players\ropz.png` |

An event's MVPs need no row.

## Followed FACEIT players

Pros' FACEIT matches, recorded from the FACEIT demo. Fame draws the views, not ELO: a title or
thumbnail leads with the name, and the ELO shows only from 3,500 up.

| Player | FACEIT nick | FACEIT player id | SteamID64 | HLTV | Portrait |
|---|---|---|---|---|---|
| donk | donk666 | e5e8e2a6-d716-4493-b949-e16965f41654 | 76561198386265483 | https://www.hltv.org/player/21167/donk | `players\donk.png` |
| s1mple | akkaman321 | ac71ba3c-d3d4-45e7-8be2-26aa3986867d | 76561198034202275 | https://www.hltv.org/player/7998/s1mple | `players\s1mple.png` |
| m3wsu | m3wsu | 0372e659-5677-4481-aff7-496d2596e5cf | 76561199058267210 | none (streamer) | none |
| m0NESY | m0NESY | 93306681-bce6-4369-8c41-e0bdba2597ed | 76561198074762801 | find on HLTV at first use | fetch at first use |
| w0nderful | w0nderful | 591e26a3-eb86-4d4c-afa8-b5754455dc03 | 76561199063068840 | find on HLTV at first use | fetch at first use |
| StRoGo | StRoGo | 9c3e501d-132c-42c8-b808-7641acfdc0ef | 76561198132414056 | none (streamer) | none |

- donk's FACEIT POVs draw the views (83 against 3 to 29 for high-ELO players nobody searches for),
  so the day's first FACEIT slot is his.
- m3wsu, m0NESY, w0nderful and StRoGo come before s1mple. StRoGo is the user's exception to the
  3,500 ELO floor.
- Reserves, only if the user asks for more: b1t, then ct0m once his account is confirmed.
- `faceit_player <nick>` gives the id, the ELO and the SteamID64. The market study behind this list
  is `metrics\estudio-faceit-2026-11-26.md` in the workspace.

Portraits live in `%USERPROFILE%\Videos\cliphub-youtube\players\<player>.png`; the
`cliphub-miniaturas` skill fetches a missing one.
