# The day's plan for a followed event

The plan lists the day's matches in the order they are played. It chooses nothing: every map of
every match gets its POV and its Short (the skill's What gets made, the user's decision of
30/11/2026). The scheduled task `cliphub-plan-dia-major` writes it at 06:30 Madrid. A run that
finds no plan once the day's first match has started writes it the same way. This is planning
only: nothing is recorded, uploaded or deleted here.

1. **Read the whole day.** In the built-in browser (HLTV never goes through Chrome), open the parent
   event page and find the stages played today (see `followed.md`). On
   `https://www.hltv.org/events/<stage id>/matches`, read every match of today's Madrid day with a
   page script (`javascript_tool`): each match's `data-unix` attribute (start time in milliseconds)
   and its two teams. Read today's finished ones on `https://www.hltv.org/results?event=<stage id>`.
   A Cloudflare check or a CAPTCHA ends the planning: report it.
2. **Write** `%USERPROFILE%\Videos\cliphub-youtube\plan-<YYYY-MM-DD>.json` (Madrid date) with
   `created_at` and, for each match by start time: `hltv_match_id`, `url`, both teams, the start
   time in Madrid (ISO with offset) and the format (BO1 or BO3). When the file exists, update it and
   keep everything a run marked as done.
3. **Work the plan by the clock** (the run does this): each map is prepared once its demo is on
   HLTV, about 30 min after the map ends, oldest first.
4. Report in Spanish, briefly: today's matches with Madrid time. Close the tabs you opened.
