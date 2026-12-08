package recapplan

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"reflect"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/sharecode"
)

const (
	ErrPlanStale         = "full_demo_plan_stale"
	ErrAssetMissing      = "full_demo_asset_missing"
	ErrVoiceUnavailable  = "voice_unavailable"
	ErrVoiceDecode       = "voice_decode_failed"
	ErrPOVContract       = "pov_contract_failed"
	ErrAudioMaster       = "audio_master_validation_failed"
	ErrFactsInsufficient = "full_demo_facts_insufficient"
)

type Error struct {
	Code   string
	Detail string
}

func (e *Error) Error() string { return e.Code + ": " + e.Detail }

var hashPattern = regexp.MustCompile(`^[a-f0-9]{64}$`)
var steamIDPattern = regexp.MustCompile(`^[0-9]{17}$`)
var crosshairPattern = regexp.MustCompile(`^CSGO(?:-[ABCDEFGHJKLMNOPQRSTUVWXYZabcdefhijkmnopqrstuvwxyz23456789]{5}){5}$`)

func ValidCrosshairCode(code string) bool {
	if !crosshairPattern.MatchString(code) {
		return false
	}
	_, err := sharecode.CrosshairCvars(code)
	return err == nil
}

func ValidHash(s string) bool { return hashPattern.MatchString(s) }

// UnmarshalJSON requires explicit decisions, including false, zero and nullable
// asset fields. Unknown fields, duplicates and partial nested objects fail.
func (o *Options) UnmarshalJSON(data []byte) error {
	type plain Options
	var decoded plain
	if err := decodeStrict(data, &decoded); err != nil {
		return err
	}
	*o = Options(decoded)
	return o.Validate()
}

// Snapshot decoding enforces the complete approval wire contract. Semantic
// freshness remains an admission check so stale plans retain their typed 409.
func (s *Snapshot) UnmarshalJSON(data []byte) error {
	type plain Snapshot
	var decoded plain
	if err := decodeStrict(data, &decoded); err != nil {
		return err
	}
	*s = Snapshot(decoded)
	return nil
}

func decodeStrict(data []byte, target any) error {
	if len(data) > 4<<20 {
		return fmt.Errorf("full demo document exceeds 4 MiB")
	}
	data = dropRetiredSponsor(data)
	if err := requireFields(data, reflect.TypeOf(target).Elem(), "$", 0); err != nil {
		return err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(target); err != nil {
		return fmt.Errorf("decode full demo document: %w", err)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return fmt.Errorf("full demo document must contain one JSON value")
	}
	return nil
}

// dropRetiredSponsor removes the wire fields of the sponsor that preceded the
// sponsor bumper slot (options.sponsor with its placement policy and the
// document's sponsor_placement), so documents approved before it still decode
// for render history. Their content hash no longer matches, so admission
// treats them as stale plans instead of rendering them.
func dropRetiredSponsor(data []byte) []byte {
	if !bytes.Contains(data, []byte(`"sponsor_placement"`)) && !bytes.Contains(data, []byte(`"placement_policy"`)) {
		return data
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var value any
	if err := dec.Decode(&value); err != nil {
		return data
	}
	if !dropRetiredSponsorValue(value) {
		return data
	}
	b, err := json.Marshal(value)
	if err != nil {
		return data
	}
	return b
}

func dropRetiredSponsorValue(value any) bool {
	dropped := false
	switch v := value.(type) {
	case map[string]any:
		if _, ok := v["sponsor_placement"]; ok {
			delete(v, "sponsor_placement")
			dropped = true
		}
		if sponsor, ok := v["sponsor"].(map[string]any); ok {
			if _, retired := sponsor["placement_policy"]; retired {
				delete(v, "sponsor")
				dropped = true
			}
		}
		for _, child := range v {
			dropped = dropRetiredSponsorValue(child) || dropped
		}
	case []any:
		for _, child := range v {
			dropped = dropRetiredSponsorValue(child) || dropped
		}
	}
	return dropped
}

// hasRetiredSponsor reports a stored document written before the sponsor
// became a bumper slot.
func hasRetiredSponsor(data []byte) bool {
	var fields map[string]json.RawMessage
	if json.Unmarshal(data, &fields) != nil {
		return false
	}
	_, ok := fields["sponsor_placement"]
	return ok
}

func requireFields(data []byte, typ reflect.Type, field string, depth int) error {
	if depth > 24 {
		return fmt.Errorf("%s: JSON nesting exceeds limit", field)
	}
	if typ.Kind() == reflect.Pointer {
		if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
			return nil
		}
		return requireFields(data, typ.Elem(), field, depth+1)
	}
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		return fmt.Errorf("%s cannot be null", field)
	}
	switch typ.Kind() {
	case reflect.Struct:
		if typ.PkgPath() == "time" {
			return nil
		}
		dec := json.NewDecoder(bytes.NewReader(data))
		tok, err := dec.Token()
		if err != nil || tok != json.Delim('{') {
			return fmt.Errorf("%s must be an object", field)
		}
		fields := make(map[string]reflect.StructField)
		for i := 0; i < typ.NumField(); i++ {
			f := typ.Field(i)
			name := strings.Split(f.Tag.Get("json"), ",")[0]
			if f.IsExported() && name != "-" {
				fields[name] = f
			}
		}
		seen := map[string]bool{}
		for dec.More() {
			tok, err := dec.Token()
			if err != nil {
				return err
			}
			name, ok := tok.(string)
			if !ok {
				return fmt.Errorf("%s: invalid key", field)
			}
			f, ok := fields[name]
			if !ok || seen[name] {
				return fmt.Errorf("%s.%s: unknown or duplicate field", field, name)
			}
			seen[name] = true
			var raw json.RawMessage
			if err := dec.Decode(&raw); err != nil {
				return err
			}
			if err := requireFields(raw, f.Type, field+"."+name, depth+1); err != nil {
				return err
			}
		}
		if _, err := dec.Token(); err != nil {
			return err
		}
		for name, f := range fields {
			if tag := f.Tag.Get("json"); !seen[name] && !strings.Contains(tag, ",omitempty") && !strings.Contains(tag, ",omitzero") {
				return fmt.Errorf("%s.%s is required", field, name)
			}
		}
	case reflect.Slice, reflect.Array:
		var entries []json.RawMessage
		if err := json.Unmarshal(data, &entries); err != nil {
			return err
		}
		if len(entries) > 10000 {
			return fmt.Errorf("%s exceeds item limit", field)
		}
		for i, entry := range entries {
			if err := requireFields(entry, typ.Elem(), fmt.Sprintf("%s[%d]", field, i), depth+1); err != nil {
				return err
			}
		}
	}
	return nil
}

func (o Options) Validate() error {
	if err := o.validateSubtitles(); err != nil {
		return err
	}
	if err := o.validateSecondCameraOptions(); err != nil {
		return err
	}
	if o.Transitions != nil {
		if err := o.Transitions.Validate(); err != nil {
			return err
		}
	}
	for _, choice := range []struct {
		name, value string
		allowed     []string
	}{
		{"profile_id", o.ProfileID, []string{ProfileChill}},
		{"source_kind", o.SourceKind, []string{"demo", "premier", "professional", "faceit"}},
		{"hud_profile", o.Capture.HUDProfile, []string{NativeHUDProfile, "native", customhud.CaptureProfile, customhud.LegacyCaptureProfile}},
		{"camera_policy", o.Capture.CameraPolicy, []string{"strict-first-person"}},
		{"contract_version", o.Capture.ContractVersion, []string{CaptureContract}},
		{"crosshair.mode", o.Capture.Crosshair.Mode, []string{"observed", "provided-code"}},
		{"voice.team_policy", o.Audio.Voice.TeamPolicy, []string{"same-side-at-packet"}},
		{"voice.normalization", o.Audio.Voice.Normalization, []string{"bounded-activity-v1", "none"}},
		{"voice.approved_fallback", o.Audio.Voice.ApprovedFallback, []string{"block", "without-voice"}},
		{"music.reference_level", o.Audio.Music.ReferenceLevel, []string{"track-lufs-minus-16-v1"}},
		{"music.loop_policy", o.Audio.Music.LoopPolicy, []string{"ordered-loop", "once-pad-silence"}},
		{"loudness.policy_version", o.Audio.Loudness.PolicyVersion, []string{"program-aac-v1"}},
		{"overlays.theme", o.Overlays.Theme, []string{"faceit-orange", OverlayThemeNeon, OverlayThemeHUD}},
		{"overlays.source", o.Overlays.Source, []string{"demo", "faceit"}},
		{"overlays.mode", o.Overlays.Mode, []string{"", "generated", "screenshots"}},
		{"outputs.media_profile", o.Outputs.MediaProfile, []string{"h264-1080p60-aac48-stereo"}},
		{"outputs.cover_policy", o.Outputs.CoverPolicy, []string{"no-cover", "generated-gameplay"}},
		{"outputs.metadata_policy", o.Outputs.MetadataPolicy, []string{"factual-v1"}},
	} {
		found := false
		for _, value := range choice.allowed {
			if value == choice.value {
				found = true
				break
			}
		}
		if !found {
			return fmt.Errorf("invalid %s %q", choice.name, choice.value)
		}
	}
	if o.Overlays.HUDTheme != "" {
		if err := customhud.ValidateTheme(o.Overlays.HUDTheme); err != nil {
			return err
		}
		if !customhud.IsCaptureProfile(o.Capture.HUDProfile) {
			return fmt.Errorf("custom HUD requires a broadcast-clean capture")
		}
	} else if customhud.IsCaptureProfile(o.Capture.HUDProfile) {
		return fmt.Errorf("broadcast-clean capture requires a custom HUD")
	}
	if o.Capture.ClipHubRadar && o.Capture.HUDProfile != customhud.CaptureProfile {
		return fmt.Errorf("ClipHub radar requires a custom HUD")
	}
	if o.Overlays.HUDPortrait != nil && !customhud.SupportsPortrait(o.Overlays.HUDTheme) {
		return fmt.Errorf("HUD portrait requires a design with a portrait")
	}
	if err := validateHUDLook(o.Overlays); err != nil {
		return err
	}
	if wm := o.Overlays.Brand.Watermark; wm != nil {
		if err := wm.Validate(); err != nil {
			return err
		}
	}
	if banner := o.Overlays.Brand.Banner; banner != nil {
		if err := banner.Validate(); err != nil {
			return err
		}
	}
	if card := o.Overlays.Brand.Subscribe; card != nil {
		if !o.Overlays.Subscribe || !card.Branded() {
			return fmt.Errorf("the subscribe card brand needs the subscribe button and a logo or a channel name")
		}
		if err := card.Validate(); err != nil {
			return err
		}
	}
	if o.Capture.XRay {
		return fmt.Errorf("full demo profile requires xray disabled")
	}
	if err := o.Capture.ProSettings.Validate(); err != nil {
		return err
	}
	if o.Capture.Crosshair.Mode == "provided-code" {
		if !ValidCrosshairCode(o.Capture.Crosshair.Code) {
			return fmt.Errorf("invalid crosshair code")
		}
	} else if o.Capture.Crosshair.Code != "" {
		return fmt.Errorf("observed crosshair must not carry a provided code")
	}
	for _, n := range []struct {
		name             string
		value, low, high float64
	}{
		{"freeze_seconds", o.Editorial.FreezeSeconds, 0, 20},
		{"voice_context_seconds", o.Editorial.VoiceContextSeconds, 0, 3},
		{"max_freeze_seconds", o.Editorial.MaxFreezeSeconds, 0, 60},
		{"death_tail_seconds", o.Editorial.DeathTailSeconds, 0, 3},
		{"round_tail_seconds", o.Editorial.RoundTailSeconds, 0, 2},
		{"voice.gain", o.Audio.Voice.Gain, 0, 2}, {"game.gain", o.Audio.Game.Gain, 0, 2},
		{"music.bed_gain_db", o.Audio.Music.BedGainDB, -24, -18},
		{"ducking.game_contribution", o.Audio.Music.Ducking.GameContribution, 0, 1},
		{"ducking.attack_ms", o.Audio.Music.Ducking.AttackMS, 1, 2000},
		{"ducking.release_ms", o.Audio.Music.Ducking.ReleaseMS, 20, 5000},
		{"ducking.threshold", o.Audio.Music.Ducking.Threshold, 0.001, 1},
		{"ducking.ratio", o.Audio.Music.Ducking.Ratio, 1, 20},
		{"loudness.target_i_lufs", o.Audio.Loudness.TargetILUFS, -14, -14},
		{"loudness.target_tp_dbtp", o.Audio.Loudness.TargetTPDBTP, -1.5, -1.5},
		{"loudness.target_lra", o.Audio.Loudness.TargetLRA, 11, 11},
	} {
		if math.IsNaN(n.value) || math.IsInf(n.value, 0) || n.value < n.low || n.value > n.high {
			return fmt.Errorf("%s must be finite and between %g and %g", n.name, n.low, n.high)
		}
	}
	if o.Editorial.MaxFreezeSeconds < o.Editorial.FreezeSeconds {
		return fmt.Errorf("max freeze must cover base freeze")
	}
	if len(o.Audio.Music.Assets) > 20 || len(o.Editorial.ManualRanges) > 200 {
		return fmt.Errorf("full demo selection exceeds item limit")
	}
	for _, ref := range o.Audio.Music.Assets {
		if err := ref.Validate(); err != nil {
			return err
		}
	}
	refs := []*AssetRef{o.Overlays.Team1Image, o.Overlays.Team2Image, o.Overlays.ScoreboardImage, o.Overlays.HUDPortrait}
	if o.Bumpers != nil {
		refs = append(refs, o.Bumpers.Intro.Video, o.Bumpers.Outro.Video)
		if o.Bumpers.Sponsor != nil {
			refs = append(refs, o.Bumpers.Sponsor.Video)
		}
	}
	for _, ref := range refs {
		if ref != nil {
			if err := ref.Validate(); err != nil {
				return err
			}
		}
	}
	if len(o.Rounds) > MaxSelectedRounds {
		return fmt.Errorf("a full demo selects at most %d rounds", MaxSelectedRounds)
	}
	for i, n := range o.Rounds {
		if n < 1 || n > 999 || (i > 0 && n <= o.Rounds[i-1]) {
			return fmt.Errorf("selected rounds must be increasing round numbers from 1 to 999")
		}
	}
	if len(o.RoundTitles) > MaxSelectedRounds {
		return fmt.Errorf("a full demo takes at most %d round titles", MaxSelectedRounds)
	}
	seenRoundTitles := map[int]bool{}
	for _, rt := range o.RoundTitles {
		if rt.Round < 1 || rt.Round > 999 || seenRoundTitles[rt.Round] {
			return fmt.Errorf("round title round %d must be unique and between 1 and 999", rt.Round)
		}
		seenRoundTitles[rt.Round] = true
		trimmed := strings.TrimSpace(rt.Title)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > MaxRoundTitleRunes {
			return fmt.Errorf("round title for round %d must be 1 to %d characters", rt.Round, MaxRoundTitleRunes)
		}
	}
	seen := map[string]bool{}
	for _, r := range o.Editorial.ManualRanges {
		if r.RoundID == "" || seen[r.RoundID] || r.StartTick < 0 || r.EndTick <= r.StartTick {
			return fmt.Errorf("invalid or duplicate manual round range %q", r.RoundID)
		}
		seen[r.RoundID] = true
	}
	return nil
}

func (a AssetRef) Validate() error {
	id, err := uuid.Parse(a.ID)
	if err != nil || id == uuid.Nil || id.String() != a.ID || !ValidHash(a.SHA256) {
		return fmt.Errorf("asset requires a canonical UUID and content SHA-256")
	}
	return nil
}

func (f Facts) Validate() error {
	if f.SchemaVersion != DocumentVersion || f.ClockKind != ClockIngame || f.TickRate < 1 || f.TickRate > 1024 || f.EndTick <= 0 || int64(f.EndTick) > int64(f.TickRate)*43200 {
		return &Error{ErrFactsInsufficient, "unsupported facts version, clock or duration"}
	}
	if !ValidHash(f.DemoSHA256) || !steamIDPattern.MatchString(f.TargetSteamID64) {
		return &Error{ErrFactsInsufficient, "demo hash and exact player identity are required"}
	}
	if len(f.Rounds) == 0 || len(f.Rounds) > 200 {
		return &Error{ErrFactsInsufficient, "no bounded round evidence"}
	}
	if err := validateCrosshairSamples(f.Crosshairs, f.EndTick); err != nil {
		return err
	}
	if f.Holds != nil && len(f.Holds.Kills) > MaxKillHolds {
		return &Error{ErrFactsInsufficient, "hold evidence exceeds resource bounds"}
	}
	seen := map[string]bool{}
	previous := -1
	for _, r := range f.Rounds {
		if r.ID == "" || seen[r.ID] || r.Number <= 0 || r.StartTick < 0 || r.StartTick < previous || r.StartTick >= f.EndTick {
			return &Error{ErrFactsInsufficient, "invalid round identity or source clock order"}
		}
		seen[r.ID] = true
		previous = r.StartTick
		if len(r.ID) > 96 || r.Number > 1000 || r.FreezeEndTick < 0 || r.FreezeEndTick > f.EndTick || r.RoundEndTick < 0 || r.RoundEndTick > f.EndTick || r.NextStartTick < 0 || r.NextStartTick > f.EndTick || len(r.Kills) > 1000 || len(r.Utility) > 1000 {
			return &Error{ErrFactsInsufficient, "round evidence exceeds source/resource bounds"}
		}
		if r.DeathTick != nil && (*r.DeathTick < r.StartTick || *r.DeathTick >= f.EndTick) {
			return &Error{ErrFactsInsufficient, "death lies outside source bounds"}
		}
	}
	return nil
}

func (s Snapshot) Validate() error {
	if err := s.Document.Validate(); err != nil {
		return err
	}
	return s.validateApproval()
}

// ValidateHistory checks a snapshot a render already carries: its document is
// a well-formed record and its approval names that document, with no blockers
// and publishable rounds. It does not check the planner version, re-hash the
// content or re-derive the timeline, so a later planner change does not make
// render history unreadable; admission runs Validate for plan freshness.
func (s Snapshot) ValidateHistory() error {
	if err := s.Document.validateRecord(); err != nil {
		return err
	}
	return s.validateApproval()
}

func (s Snapshot) validateApproval() error {
	if len(s.Document.Blockers) != 0 {
		b := s.Document.Blockers[0]
		return &Error{b.Code, b.Message}
	}
	if len(s.Document.Rounds) == 0 || len(s.Document.Timeline) == 0 {
		return &Error{ErrFactsInsufficient, "an approved Full Demo requires publishable rounds"}
	}
	if s.Approval.PlanHash != s.Document.PlanHash || s.Approval.Timestamp.IsZero() || s.Approval.AllowSafeTailTrim != s.Document.Options.Editorial.AllowSafeTailTrim {
		return &Error{ErrPlanStale, "approval does not match the document and safety rule"}
	}
	return nil
}

func (d Document) Validate() error {
	if d.PlannerVersion != PlannerVersion && d.PlannerVersion != LegacyPlannerVersion {
		return fmt.Errorf("unsupported full demo document version")
	}
	if err := d.validateRecord(); err != nil {
		return err
	}
	if err := d.Options.Validate(); err != nil {
		return err
	}
	if err := d.validateSecondCamera(); err != nil {
		return err
	}
	hash, err := d.Hash()
	if err != nil {
		return err
	}
	if !ValidHash(d.PlanHash) || hash != d.PlanHash {
		return &Error{ErrPlanStale, "document content hash differs"}
	}
	if err := ValidateTimeline(d.Timeline); err != nil {
		return err
	}
	expected := d
	expected.Blockers = append([]Notice{}, d.Blockers...)
	if err := expected.RebuildTimeline(); err != nil {
		return err
	}
	gotTimeline, err := HashValue(d.Timeline)
	if err != nil {
		return err
	}
	wantTimeline, err := HashValue(expected.Timeline)
	if err != nil {
		return err
	}
	if gotTimeline != wantTimeline {
		return fmt.Errorf("full demo timeline does not derive from its round and bumper document")
	}
	return nil
}

// validateRecord checks what a stored document must hold whatever planner wrote
// it: its identity, clock, input, resource bounds and round coverage.
func (d Document) validateRecord() error {
	if d.SchemaVersion != DocumentVersion || d.Revision < 1 {
		return fmt.Errorf("unsupported full demo document version")
	}
	if _, err := uuid.Parse(d.PlanID); err != nil {
		return fmt.Errorf("invalid plan id: %w", err)
	}
	if d.Clock.SourceKind != ClockIngame || d.Clock.TickRate < 1 || d.Clock.TickRate > 1024 || d.Clock.FPS != OutputFPS || d.Clock.SampleRate != SampleRate {
		return fmt.Errorf("unsupported full demo clock")
	}
	if !ValidHash(d.Input.DemoSHA256) || !ValidHash(d.Input.FactsHash) || !steamIDPattern.MatchString(d.Input.TargetSteamID64) {
		return fmt.Errorf("invalid full demo input identity")
	}
	if len(d.Rounds) > 200 || len(d.Assets) > 100 || len(d.Voice.Activity) > 10000 || len(d.Warnings) > 1000 || len(d.Blockers) > 1000 {
		return fmt.Errorf("full demo document exceeds resource bounds")
	}
	if err := validateCrosshairSamples(d.Crosshairs, d.Clock.TickRate*43200); err != nil {
		return err
	}
	seen := map[string]bool{}
	previousEnd := 0
	for _, round := range d.Rounds {
		if round.ID == "" || len(round.ID) > 96 || seen[round.ID] || round.Number < 1 || round.Number > 1000 || round.CaptureStartTick < 0 || round.RequestedStartTick < round.CaptureStartTick || round.RequestedStartTick < previousEnd || round.RequestedEndTick <= round.RequestedStartTick || round.RequestedEndTick > round.CaptureEndTick || round.EffectiveEndTick > round.RequestedEndTick || round.EffectiveEndTick <= round.RequestedStartTick || int64(round.CaptureEndTick) > int64(d.Clock.TickRate)*43200 || round.LiveEndTick < round.RequestedStartTick || round.LiveEndTick > round.RequestedEndTick || round.EffectiveEndTick < min(round.LiveEndTick+1, round.RequestedEndTick) || len(round.Kills) > 1000 || len(round.Utility) > 1000 {
			return fmt.Errorf("invalid Full Demo round coverage: %s", round.ID)
		}
		seen[round.ID] = true
		previousEnd = round.EffectiveEndTick
	}
	return d.validateHook()
}

func validateCrosshairSamples(samples []CrosshairSample, endTick int) error {
	if len(samples) > 4096 {
		return fmt.Errorf("crosshair evidence exceeds resource bounds")
	}
	previous := -1
	for _, sample := range samples {
		if sample.Tick < 0 || sample.Tick < previous || sample.Tick > endTick || len(sample.Code) > 64 {
			return fmt.Errorf("invalid crosshair evidence timeline")
		}
		previous = sample.Tick
	}
	return nil
}

// MaxTeamNameRunes bounds a team name on the HUD scoreboard.
const MaxTeamNameRunes = 32

// validateHUDLook checks the render-only HUD choices: a user theme, the
// composition switches and the team names. Each needs a custom HUD.
func validateHUDLook(o OverlayOptions) error {
	custom := o.HUDCustom != nil || o.HUDOptions != (customhud.Options{}) || o.TeamNames != (customhud.Teams{})
	if custom && o.HUDTheme == "" {
		return fmt.Errorf("HUD theme, options and team names require a custom HUD")
	}
	if o.HUDCustom != nil {
		if err := o.HUDCustom.Validate(); err != nil {
			return fmt.Errorf("hud_custom: %w", err)
		}
	}
	for _, name := range []string{o.TeamNames.CTStart, o.TeamNames.TStart} {
		if name != strings.TrimSpace(name) || utf8.RuneCountInString(name) > MaxTeamNameRunes || strings.IndexFunc(name, unicode.IsControl) >= 0 {
			return fmt.Errorf("team names must be trimmed and hold at most %d characters", MaxTeamNameRunes)
		}
	}
	return nil
}
