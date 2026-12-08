// Package killplan defines the JSON document emitted by zv-parser:
// the structured "kill plan" that downstream workers (recorder, composer)
// consume to drive the rest of the pipeline.
package killplan

import (
	"encoding/json"
	"strconv"
	"time"
)

// SchemaVersion identifies the kill plan document format. Downstream
// consumers should reject versions they do not understand.
const SchemaVersion = "1.2"

// Plan is the top-level kill plan document.
type Plan struct {
	SchemaVersion string    `json:"schema_version"`
	GeneratedAt   time.Time `json:"generated_at"`
	Demo          Demo      `json:"demo"`
	Target        Target    `json:"target"`
	Rules         any       `json:"rules,omitempty"`
	Segments      []Segment `json:"segments"`
	Stats         Stats     `json:"stats"`
	// Rounds is each round's winner and the target's side, in round order; kill plans only.
	Rounds []RoundResult `json:"rounds,omitempty"`
}

// RoundResult is how one round ended. TargetSide is empty when the target was not playing at the end.
type RoundResult struct {
	Number     int    `json:"number"`
	Winner     string `json:"winner"`
	TargetSide string `json:"target_side,omitempty"`
}

// Demo holds metadata about the source demo file.
type Demo struct {
	Path          string `json:"path"`
	SHA256        string `json:"sha256"`
	Map           string `json:"map"`
	Tickrate      int    `json:"tickrate"`
	DurationTicks int    `json:"duration_ticks"`
	CS2Build      int    `json:"cs2_build,omitempty"`
	PatchVersion  int    `json:"patch_version,omitempty"`
	// FirstFullPacketTick is the first full-snapshot tick (diagnostic).
	// It is not a playability class; zv demo probe owns that verdict.
	FirstFullPacketTick *int `json:"first_full_packet_tick,omitempty"`
}

// Target identifies the player whose kills the plan is built around.
type Target struct {
	SteamID64   string `json:"steamid64"`
	NameInDemo  string `json:"name_in_demo"`
	TeamAtStart string `json:"team_at_start"`
}

// Segment is one contiguous recording range covering one or more kills.
type Segment struct {
	ID        string `json:"id"`
	Round     int    `json:"round"`
	TickStart int    `json:"tick_start"`
	TickEnd   int    `json:"tick_end"`
	// LiveEndTick is the last tick where target POV must stay locked. Recording
	// may continue through TickEnd for outro overlays or post-kill tails.
	LiveEndTick int            `json:"live_end_tick,omitempty"`
	Kills       []Kill         `json:"kills,omitempty"`
	Utility     []UtilityThrow `json:"utility,omitempty"`
	// Death is the target's death a death clip ends on; nil on every other segment.
	Death *Kill `json:"death,omitempty"`
	// POV is the player filmed in a multi-POV plan; nil means the plan target.
	POV *Target `json:"pov,omitempty"`
	// WinProb is the post-plant round-win chance inside the window, for the Short overlay.
	WinProb []WinProbSpan `json:"win_prob,omitempty"`
}

// WinProbSpan is the post-plant win chance over a tick range (tacticalplan wp1). It
// exists only while the bomb has 5 s or more left and each side has 2 or more alive.
type WinProbSpan struct {
	TickStart int `json:"tick_start"`
	TickEnd   int `json:"tick_end"`
	// CTPct is the CT side's chance in whole percent; T has the rest.
	CTPct int `json:"ct_pct"`
}

// Kill captures the metadata downstream stages need to choose effects
// (zoom, flash, slow-mo) and frame the cinematography.
type Kill struct {
	Tick      int        `json:"tick"`
	Weapon    string     `json:"weapon"`
	Headshot  bool       `json:"headshot"`
	Wallbang  bool       `json:"wallbang"`
	Killer    Player     `json:"killer"`
	Victim    Player     `json:"victim"`
	KillerPos [3]float64 `json:"killer_pos"`
	VictimPos [3]float64 `json:"victim_pos"`
	// ClutchVs is the enemies the killer faced as the last one alive, victim included; 0 otherwise.
	ClutchVs int `json:"clutch_vs,omitempty"`
	// ClutchResult is ClutchWon or ClutchLost from the round winner; empty when not a clutch or unknown.
	ClutchResult  string `json:"clutch_result,omitempty"`
	NoScope       bool   `json:"no_scope,omitempty"`
	ThroughSmoke  bool   `json:"through_smoke,omitempty"`
	AttackerBlind bool   `json:"attacker_blind,omitempty"`
	// WinProbSwing is the change in the killer side's round-win chance (tacticalplan wp1), -1 to 1.
	WinProbSwing float64 `json:"win_prob_swing,omitempty"`
	// Entry is the round's opening kill; Flick a gun kill right after a turn of 45 degrees or more in 0.2 s.
	Entry bool `json:"entry,omitempty"`
	Flick bool `json:"flick,omitempty"`
	// Retake is a CT kill after the plant in a round CT won; EcoWin a kill in a round won on a clearly smaller buy.
	Retake bool `json:"retake,omitempty"`
	EcoWin bool `json:"eco_win,omitempty"`
	// PostPlant is a kill in a live round with the bomb planted, by either side.
	PostPlant bool `json:"post_plant,omitempty"`
}

// Clutch results a Kill carries.
const (
	ClutchWon  = "won"
	ClutchLost = "lost"
)

// UtilityThrow captures one target-player utility event that can become a
// standalone teaching clip, for example a smoke lineup.
type UtilityThrow struct {
	ID               string       `json:"id"`
	Type             string       `json:"type"`
	Round            int          `json:"round"`
	ThrowTick        int          `json:"throw_tick"`
	PopTick          int          `json:"pop_tick,omitempty"`
	ExpireTick       int          `json:"expire_tick,omitempty"`
	Thrower          Player       `json:"thrower"`
	ThrowPos         [3]float64   `json:"throw_pos"`
	LandingPos       [3]float64   `json:"landing_pos"`
	LandingSource    string       `json:"landing_source,omitempty"`
	ThrowPlace       string       `json:"throw_place,omitempty"`
	ThrowStateTick   int          `json:"throw_state_tick,omitempty"`
	ThrowStateSource string       `json:"throw_state_source,omitempty"`
	ThrowAction      string       `json:"throw_action,omitempty"`
	ThrowClick       string       `json:"throw_click,omitempty"`
	ViewYaw          float64      `json:"view_yaw,omitempty"`
	ViewPitch        float64      `json:"view_pitch,omitempty"`
	ThrowEyePos      [3]float64   `json:"throw_eye_pos,omitempty"`
	Stance           string       `json:"stance,omitempty"`
	Movement         string       `json:"movement,omitempty"`
	Speed2D          float64      `json:"speed_2d"`
	OnGround         bool         `json:"on_ground"`
	Walking          bool         `json:"walking"`
	Ducking          bool         `json:"ducking"`
	LineupMatch      *LineupMatch `json:"lineup_match,omitempty"`
}

// LineupMatch is the optional manual-catalog annotation for a utility throw.
// The parser/editor should leave it empty when the destination is not known.
type LineupMatch struct {
	ID            string  `json:"id,omitempty"`
	Destination   string  `json:"destination,omitempty"`
	FromArea      string  `json:"from_area,omitempty"`
	Side          string  `json:"side,omitempty"`
	Confidence    float64 `json:"confidence,omitempty"`
	DistanceUnits float64 `json:"distance_units,omitempty"`
}

// Player is the victim's identity at the moment of the kill.
type Player struct {
	SteamID64  string `json:"steamid64"`
	NameInDemo string `json:"name_in_demo"`
	TeamAtKill string `json:"team_at_kill"`
}

// Stats summarises what the parser observed; useful to display in the UI.
type Stats struct {
	TotalKillsTarget     int     `json:"total_kills_target"`
	KillsAfterFilters    int     `json:"kills_after_filters"`
	TotalUtilityTarget   int     `json:"total_utility_target,omitempty"`
	UtilityAfterFilters  int     `json:"utility_after_filters,omitempty"`
	TotalSmokesTarget    int     `json:"total_smokes_target,omitempty"`
	SmokesAfterFilters   int     `json:"smokes_after_filters,omitempty"`
	SegmentsCreated      int     `json:"segments_created"`
	DurationSecondsTotal float64 `json:"duration_seconds_total"`
}

// MarshalJSON guarantees that every emitted plan carries the current
// SchemaVersion, even when callers constructed the Plan as a zero value.
func (p Plan) MarshalJSON() ([]byte, error) {
	type alias Plan
	p.SchemaVersion = SchemaVersion
	return json.Marshal(alias(p))
}

// NewPlan returns a Plan pre-populated with the current schema version,
// a UTC timestamp, and an empty segments slice.
func NewPlan() Plan {
	return Plan{
		SchemaVersion: SchemaVersion,
		GeneratedAt:   time.Now().UTC(),
		Segments:      []Segment{},
	}
}

// FormatSegmentID renders a 1-based segment number as "seg-001", zero-padded
// to three digits (or as many as fit).
func FormatSegmentID(n int) string {
	if n >= 0 && n < 1000 {
		var b [7]byte
		copy(b[:], "seg-000")
		b[6] = byte('0' + n%10)
		b[5] = byte('0' + n/10%10)
		b[4] = byte('0' + n/100)
		return string(b[:])
	}
	if n > -100 && n < 0 {
		var b [7]byte
		copy(b[:], "seg--00")
		abs := -n
		b[6] = byte('0' + abs%10)
		if abs >= 10 {
			b[5] = byte('0' + abs/10)
		}
		return string(b[:])
	}
	return "seg-" + strconv.Itoa(n)
}
