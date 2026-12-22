// Package recording defines the local recording contract consumed by
// zv-recorder. It intentionally does not know about HTTP, Asynq, or Postgres.
package recording

import (
	"fmt"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
)

const steamID64AccountIDBase uint64 = 76561197960265728

// CaptureContractVersion identifies the recorder behavior required before a
// persisted capture may be reused. V2 binds the verified capture to the exact
// demo, timeline, target, and profile through CaptureInputFingerprint.
const CaptureContractVersion = "observer-steamid-input-v2"

// LegacyCaptureContractVersion is the durable V1 contract emitted before
// capture-input fingerprints existed. It remains readable so an upgrade does
// not strand already verified local captures whose source is no longer
// available. New recordings must never emit this version.
const LegacyCaptureContractVersion = "observer-steamid-v1"

// Capture console markers are written by the HLAE runtime and consumed by the
// recorder. A plan names the requested behavior; only the verified marker
// attests that the runtime completed every protected capture window.
const (
	CaptureFailedMarker   = "ZACKVIDEO_CAPTURE_FAILED_OBSERVER_STEAMID_V1"
	CaptureVerifiedMarker = "ZACKVIDEO_CAPTURE_VERIFIED_OBSERVER_STEAMID_V1"
)

type CaptureMode string

const (
	CaptureModeReal   CaptureMode = "real"
	CaptureModeFake   CaptureMode = "fake"
	CaptureModeDryRun CaptureMode = "dry_run"
)

func CaptureFailedAttestation(token string) string {
	return CaptureFailedMarker + ":" + token
}

func CaptureVerifiedAttestation(token string) string {
	return CaptureVerifiedMarker + ":" + token
}

const (
	defaultDeathnoticeSafeZoneX       = 0.28
	defaultDeathnoticeSafeZoneY       = 0.82
	defaultDeathnoticeLifetimeSeconds = 1.6
)

// StreamMode names the HLAE output strategy.
type StreamMode string

const (
	// StreamModeFFmpegDirect uses the candidate direct ffmpeg mirv_streams
	// command being validated by the HLAE prototype.
	StreamModeFFmpegDirect StreamMode = "ffmpeg_direct"

	// StreamModeTGASequence is the fallback raw-frame path.
	StreamModeTGASequence StreamMode = "tga_sequence"
)

// HUDMode controls whether HLAE records a clean stream or the in-game HUD.
type HUDMode string

const (
	// HUDModeGameplay keeps the CS2 HUD, crosshair, killfeed, weapon, ammo,
	// and health visible for a normal gameplay-looking recording.
	HUDModeGameplay HUDMode = "gameplay"

	// HUDModeClean hides the HUD for cinematic/effects-friendly captures.
	HUDModeClean HUDMode = "clean"

	// HUDModeDeathnotices hides the gameplay HUD but keeps kill notices visible.
	HUDModeDeathnotices HUDMode = "deathnotices"
)

// Valid reports whether the value is one of the recording-stage HUD modes.
// Keep this boundary here so CLI plans and orchestrator startup cannot drift.
func (m HUDMode) Valid() bool {
	return m == HUDModeGameplay || m == HUDModeClean || m == HUDModeDeathnotices
}

// Stream encoder names for the HLAE stream ffmpeg output. libx264 (the empty
// default) is the software encoder; the others select hardware encoders by
// driver. They map 1:1 to the ffmpeg lines emitted by scriptgen.
const (
	EncoderDefault string = ""        // libx264
	EncoderLibx264 string = "libx264" // explicit software x264
	EncoderNVENC   string = "nvenc-h264"
	EncoderAMF     string = "amf-h264"
	EncoderQSV     string = "qsv-h264"
)

// ValidEncoder reports whether encoder is one of the selectable stream
// encoders (the empty default is valid and means libx264).
func ValidEncoder(encoder string) bool {
	switch encoder {
	case EncoderDefault, EncoderLibx264, EncoderNVENC, EncoderAMF, EncoderQSV:
		return true
	}
	return false
}

// StreamConfig describes how HLAE should emit raw recordings.
// PortraitSafeKillfeed requests target-filtered notices for portrait delivery:
// deathnotice-only capture moves them into the safe area, while gameplay
// capture preserves the native HUD layout for editor overlay.
type StreamConfig struct {
	FullDemoProfile      string                   `json:"full_demo_profile,omitempty"`
	FullDemoCapture      recapplan.CaptureOptions `json:"full_demo_capture,omitzero"`
	Mode                 StreamMode               `json:"mode"`
	HUDMode              HUDMode                  `json:"hud_mode,omitempty"`
	FPS                  int                      `json:"fps"`
	Width                int                      `json:"width"`
	Height               int                      `json:"height"`
	CRF                  int                      `json:"crf,omitempty"`
	Encoder              string                   `json:"encoder,omitempty"`
	PortraitSafeKillfeed bool                     `json:"portrait_safe_killfeed,omitempty"`
	DeathnoticeSafeZoneX float64                  `json:"deathnotice_safe_zone_x,omitempty"`
	DeathnoticeSafeZoneY float64                  `json:"deathnotice_safe_zone_y,omitempty"`
	DeathnoticeLifetime  float64                  `json:"deathnotice_lifetime_seconds,omitempty"`
	// VictimReplay adds a second demo pass that re-records each segment's last
	// kill from the victim's POV (RecordingSegment.VictimReplay).
	VictimReplay bool `json:"victim_replay,omitempty"`
}

// DefaultPlaybackTimescale speeds unrecorded demo gaps when PlaybackTimescale is 0.
// Set PlaybackTimescale to 1 to disable.
const DefaultPlaybackTimescale = 8

// DefaultPlaybackSettleSeconds is the demo_timescale 1x settle applied before a
// record window after a sped-up gap, when PlaybackSettleSeconds is 0.
const DefaultPlaybackSettleSeconds = 2

// RuntimeConfig captures HLAE runtime toggles that affect timing.
type RuntimeConfig struct {
	// PlaybackTimescale is the demo_timescale used between record windows.
	// Recording itself always runs at 1. Zero means DefaultPlaybackTimescale;
	// 1 disables the speedup.
	PlaybackTimescale float64 `json:"playback_timescale,omitempty"`
	// PlaybackSettleSeconds is how many seconds before a record window the
	// demo_timescale is restored to 1x so the camera and demo settle. Zero
	// means DefaultPlaybackSettleSeconds.
	PlaybackSettleSeconds float64 `json:"playback_settle_seconds,omitempty"`
	QuitTickPad           int     `json:"quit_tick_pad,omitempty"`
}

// Normalized fills default playback speed and settle time so a persisted 0
// matches the current defaults. Gap speedup does not change recorded pixels.
func (c RuntimeConfig) Normalized() RuntimeConfig {
	if c.PlaybackTimescale == 0 {
		c.PlaybackTimescale = DefaultPlaybackTimescale
	}
	if c.PlaybackSettleSeconds == 0 {
		c.PlaybackSettleSeconds = DefaultPlaybackSettleSeconds
	}
	return c
}

// RecordingPlan is the lowest-level input to script generation.
type RecordingPlan struct {
	FullDemoSources       []recapplan.Document `json:"full_demo_sources,omitempty"`
	FullDemo              *recapplan.Document  `json:"full_demo,omitempty"`
	CaptureContract       string               `json:"capture_contract"`
	KillPlanSchemaVersion string               `json:"killplan_schema_version"`
	DemoPath              string               `json:"demo_path"`
	DemoSHA256            string               `json:"demo_sha256"`
	DemoMap               string               `json:"demo_map,omitempty"`
	DemoDurationTicks     int                  `json:"demo_duration_ticks,omitempty"`
	OutputDir             string               `json:"output_dir"`
	TargetSteamID64       string               `json:"target_steamid64"`
	TargetNameInDemo      string               `json:"target_name_in_demo,omitempty"`
	TargetAccountID       uint32               `json:"target_account_id"`
	Tickrate              int                  `json:"tickrate"`
	Segments              []RecordingSegment   `json:"segments"`
	EditorialSegmentIDs   []string             `json:"editorial_segment_ids,omitempty"`
	Stream                StreamConfig         `json:"stream"`
	Runtime               RuntimeConfig        `json:"runtime"`
	Pasada                *cinematic.Pasada    `json:"pasada,omitempty"`
}

// RecordingSegment is one HLAE record window.
type RecordingSegment struct {
	ExactWindow bool                    `json:"exact_window,omitempty"`
	ID          string                  `json:"id"`
	Round       int                     `json:"round,omitempty"`
	TickStart   int                     `json:"tick_start"`
	TickEnd     int                     `json:"tick_end"`
	LiveEndTick int                     `json:"live_end_tick,omitempty"`
	Kills       []killplan.Kill         `json:"kills,omitempty"`
	Utility     []killplan.UtilityThrow `json:"utility,omitempty"`
	// VictimReplay is the victim POV window captured after the main pass.
	VictimReplay *VictimReplay `json:"victim_replay,omitempty"`
	// POVSteamID64 overrides the plan target. Only CaptureSegments sets it,
	// on the synthetic replay windows; plan segments never carry it.
	POVSteamID64 string `json:"pov_steamid64,omitempty"`
	// Observe is the player a multi-POV plan segment films; nil means the
	// plan target, so single-POV plans and their stored captures are unchanged.
	Observe *killplan.Target `json:"observe,omitempty"`
	// AfterReplays records the last play after the replay pass: it reaches the
	// demo end, so no rewind could follow it.
	AfterReplays bool `json:"after_replays,omitempty"`
	// ReplayOnly skips the main window: a stored capture already has its clip,
	// so this run records only the victim replay.
	ReplayOnly bool `json:"replay_only,omitempty"`
	// WinProb is the kill plan's post-plant win chance, read by the Short overlay.
	WinProb      []killplan.WinProbSpan  `json:"win_prob,omitempty"`
	SecondCamera *recapplan.CameraWindow `json:"second_camera,omitempty"`
}

// VictimReplay is the window around one kill seen by the player who died.
type VictimReplay struct {
	SteamID64 string `json:"steamid64"`
	KillTick  int    `json:"kill_tick"`
	TickStart int    `json:"tick_start"`
	TickEnd   int    `json:"tick_end"`
}

// RecordingArtifact is one file discovered after recording.
type RecordingArtifact struct {
	VideoStreams         int             `json:"video_streams,omitempty"`
	AudioStreams         int             `json:"audio_streams,omitempty"`
	AudioCodec           string          `json:"audio_codec,omitempty"`
	AudioDurationSeconds float64         `json:"audio_duration_seconds,omitempty"`
	CaptureRevision      string          `json:"capture_revision,omitempty"`
	ContentSHA256        string          `json:"content_sha256,omitempty"`
	StorageKey           string          `json:"storage_key,omitempty"`
	SegmentID            string          `json:"segment_id,omitempty"`
	TakeID               string          `json:"take_id,omitempty"`
	Type                 string          `json:"type,omitempty"`
	Role                 string          `json:"role,omitempty"`
	Path                 string          `json:"path"`
	SizeBytes            int64           `json:"size_bytes"`
	DurationSeconds      float64         `json:"duration_seconds,omitempty"`
	FrameCount           int64           `json:"frame_count,omitempty"`
	FrameRate            string          `json:"frame_rate,omitempty"`
	Codec                string          `json:"codec,omitempty"`
	Width                int             `json:"width,omitempty"`
	Height               int             `json:"height,omitempty"`
	BitsPerPixel         float64         `json:"bits_per_pixel,omitempty"`
	SampleRate           int             `json:"sample_rate,omitempty"`
	Channels             int             `json:"channels,omitempty"`
	ProbeError           string          `json:"probe_error,omitempty"`
	PictureDefects       []PictureDefect `json:"picture_defects,omitempty"`
	AudioDefects         []AudioDefect   `json:"audio_defects,omitempty"`
	AudioChecked         bool            `json:"audio_checked,omitempty"`
}

// RecordingResult is the file emitted by zv-recorder after a run.
type RecordingResult struct {
	FullDemoRuns            []FullDemoCaptureRun     `json:"full_demo_runs,omitempty"`
	ScriptStorageKey        string                   `json:"script_storage_key,omitempty"`
	FullDemoEvidence        *FullDemoCaptureEvidence `json:"full_demo_evidence,omitempty"`
	Plan                    RecordingPlan            `json:"plan"`
	Script                  string                   `json:"script"`
	Artifacts               []RecordingArtifact      `json:"artifacts"`
	Performance             *RecordingPerformance    `json:"performance,omitempty"`
	CaptureMode             CaptureMode              `json:"capture_mode"`
	CaptureInputFingerprint string                   `json:"capture_input_fingerprint"`
	CaptureVerified         bool                     `json:"capture_verified,omitempty"`
	CaptureRevision         string                   `json:"capture_revision,omitempty"`
	PublicationPending      bool                     `json:"publication_pending,omitempty"`
	Warnings                []string                 `json:"warnings,omitempty"`
	InvalidSegmentIDs       []string                 `json:"invalid_segment_ids,omitempty"`
	Error                   string                   `json:"error,omitempty"`
}

// RecordingPerformance contains monotonic timings for one or more physical
// recorder runs represented by a recording result.
type RecordingPerformance struct {
	Version int                       `json:"version"`
	Runs    []RecordingRunPerformance `json:"runs"`
}

// RecordingRunPerformance describes one recorder process: its segments and
// stream, and elapsed timings. IncrementalMuxMS can overlap LaunchAndCaptureMS
// and must not be added to BeforeResultWriteMS.
type RecordingRunPerformance struct {
	CaptureSegmentIDs []string     `json:"capture_segment_ids"`
	Stream            StreamConfig `json:"stream"`
	// TickZeroDemoCopy marks a run where CS2 played the demo copy whose first
	// Packet and FullPacket sit at demo tick 0, not the SHA-bound original.
	TickZeroDemoCopy    bool                          `json:"tick_zero_demo_copy,omitempty"`
	PrepareMS           int64                         `json:"prepare_ms,omitempty"`
	LaunchAndCaptureMS  int64                         `json:"launch_and_capture_ms,omitempty"`
	IncrementalMuxMS    int64                         `json:"incremental_mux_ms,omitempty"`
	ArtifactProbeMS     int64                         `json:"artifact_probe_ms,omitempty"`
	FinalMuxMS          int64                         `json:"final_mux_ms,omitempty"`
	ValidationMS        int64                         `json:"validation_ms,omitempty"`
	BeforeResultWriteMS int64                         `json:"before_result_write_ms,omitempty"`
	Events              []RecordingPerformanceEvent   `json:"events,omitempty"`
	Segments            []RecordingSegmentPerformance `json:"segments,omitempty"`
}

// RecordingSegmentPerformance combines observed recorder markers with probed
// video metadata. Marker timings describe when zv-recorder observed the
// requested HLAE commands, not exact encoder boundaries.
type RecordingSegmentPerformance struct {
	SegmentID               string  `json:"segment_id"`
	RecordStartObservedMS   int64   `json:"record_start_observed_ms,omitempty"`
	RecordEndObservedMS     int64   `json:"record_end_observed_ms,omitempty"`
	RequestedActiveMS       int64   `json:"requested_active_ms,omitempty"`
	VideoFrameCount         int64   `json:"video_frame_count,omitempty"`
	VideoDurationSeconds    float64 `json:"video_duration_seconds,omitempty"`
	ObservedFramesPerSecond float64 `json:"observed_frames_per_second,omitempty"`
}

// RecordingPerformanceEvent is a recorder marker observed in the CS2 console.
// ElapsedMS is measured when the recorder observes the marker, not when an
// encoded frame reaches disk.
type RecordingPerformanceEvent struct {
	Kind         string `json:"kind"`
	SegmentID    string `json:"segment_id,omitempty"`
	TargetTick   int    `json:"target_tick,omitempty"`
	ObservedTick int    `json:"observed_tick,omitempty"`
	ElapsedMS    int64  `json:"elapsed_ms"`
}

// DefaultStreamConfig returns the current V1 target recording format.
func DefaultStreamConfig() StreamConfig {
	return StreamConfig{
		Mode:    StreamModeFFmpegDirect,
		HUDMode: HUDModeGameplay,
		FPS:     60,
		Width:   1920,
		Height:  1080,
		CRF:     18,
	}
}

// NewPlanFromKillPlan converts parser output into the local recorder contract.
func NewPlanFromKillPlan(plan killplan.Plan, demoPath, outputDir string, stream StreamConfig, documents ...*recapplan.Document) (RecordingPlan, error) {
	var fullDemo *recapplan.Document
	if len(documents) > 0 && documents[0] != nil {
		fullDemo = documents[0]
		stream.FullDemoProfile, stream.FullDemoCapture = recapplan.ProfileChill, fullDemo.Options.Capture
		stream.Width, stream.Height = fullDemo.Options.Capture.CaptureSize()
	}
	accountID, err := AccountIDFromSteamID64(plan.Target.SteamID64)
	if err != nil {
		return RecordingPlan{}, err
	}
	stream = normalizeStreamConfig(stream)
	if fullDemo != nil {
		stream.VictimReplay = false
	}
	out := RecordingPlan{
		FullDemo:              fullDemo,
		CaptureContract:       CaptureContractVersion,
		KillPlanSchemaVersion: plan.SchemaVersion,
		DemoPath:              demoPath,
		DemoSHA256:            plan.Demo.SHA256,
		DemoMap:               plan.Demo.Map,
		DemoDurationTicks:     plan.Demo.DurationTicks,
		OutputDir:             outputDir,
		TargetSteamID64:       plan.Target.SteamID64,
		TargetNameInDemo:      plan.Target.NameInDemo,
		TargetAccountID:       accountID,
		Tickrate:              plan.Demo.Tickrate,
		Stream:                stream,
		Runtime: RuntimeConfig{
			PlaybackTimescale: DefaultPlaybackTimescale,
			QuitTickPad:       200,
		},
	}
	for _, s := range plan.Segments {
		out.EditorialSegmentIDs = append(out.EditorialSegmentIDs, s.ID)
		out.Segments = append(out.Segments, RecordingSegment{
			ExactWindow: fullDemo != nil,
			ID:          s.ID,
			Round:       s.Round,
			TickStart:   s.TickStart,
			TickEnd:     s.TickEnd,
			LiveEndTick: s.LiveEndTick,
			// Recap sidecars can list buy-time nades after the live window was clamped.
			Kills:   killsInsideWindow(s.Kills, s.TickStart, s.TickEnd),
			Utility: utilityInsideWindow(s.Utility, s.TickStart, s.TickEnd),
			Observe: observedPOV(s, plan.Target),
			WinProb: s.WinProb,
		})
	}
	// Kill-plan order is editorial: a top-moments selection is deliberately
	// best-first. Capture order is a different contract because one demo
	// playback can only advance safely through non-overlapping windows.
	sort.SliceStable(out.Segments, func(i, j int) bool {
		if out.Segments[i].TickStart != out.Segments[j].TickStart {
			return out.Segments[i].TickStart < out.Segments[j].TickStart
		}
		if out.Segments[i].TickEnd != out.Segments[j].TickEnd {
			return out.Segments[i].TickEnd < out.Segments[j].TickEnd
		}
		return out.Segments[i].ID < out.Segments[j].ID
	})
	if fullDemo != nil {
		assignSecondCameras(out.Segments, fullDemo.SecondCamera)
	}
	if out.Stream.VictimReplay {
		last := len(out.Segments) - 1
		for i := range out.Segments {
			if i == last && reachesDemoEnd(out.Segments[i], out) {
				out.Segments[i].AfterReplays = slices.ContainsFunc(out.Segments[:last], func(s RecordingSegment) bool { return s.VictimReplay != nil })
				break
			}
			out.Segments[i].VictimReplay = victimReplayFor(out.Segments[i], out)
		}
	}
	if err := out.Validate(); err != nil {
		return RecordingPlan{}, err
	}
	return out, nil
}

func killsInsideWindow(kills []killplan.Kill, start, end int) []killplan.Kill {
	if len(kills) == 0 {
		// Match the recorder's JSON transport: omitempty decodes an empty list
		// as nil, and attempt validation compares the complete in-memory plan.
		return nil
	}
	var out []killplan.Kill
	for _, kill := range kills {
		if kill.Tick >= start && kill.Tick <= end {
			out = append(out, kill)
		}
	}
	return out
}

func utilityInsideWindow(utility []killplan.UtilityThrow, start, end int) []killplan.UtilityThrow {
	if len(utility) == 0 {
		return nil // Canonical empty list across the recorder JSON boundary.
	}
	var out []killplan.UtilityThrow
	for _, throw := range utility {
		if throw.ThrowTick >= start && throw.ThrowTick <= end {
			out = append(out, throw)
		}
	}
	return out
}

// ToKillPlan reconstructs the factual plan embedded in a recording result.
// RecordingPlan intentionally carries every identity and event field needed by
// downstream scoring and rhythm analysis, so resumed render workflows do not
// need to guess or locate a separate parser artifact.
func (p RecordingPlan) ToKillPlan() killplan.Plan {
	out := killplan.NewPlan()
	out.Demo = killplan.Demo{
		Path:          p.DemoPath,
		SHA256:        p.DemoSHA256,
		Map:           p.DemoMap,
		Tickrate:      p.Tickrate,
		DurationTicks: p.DemoDurationTicks,
	}
	out.Target = killplan.Target{
		SteamID64:  p.TargetSteamID64,
		NameInDemo: p.TargetNameInDemo,
	}
	orderedSegments := p.SegmentsInEditorialOrder()
	out.Segments = make([]killplan.Segment, 0, len(orderedSegments))
	for _, segment := range orderedSegments {
		converted := killplan.Segment{
			ID:          segment.ID,
			Round:       segment.Round,
			TickStart:   segment.TickStart,
			TickEnd:     segment.TickEnd,
			LiveEndTick: segment.LiveEndTick,
			Kills:       append([]killplan.Kill(nil), segment.Kills...),
			Utility:     append([]killplan.UtilityThrow(nil), segment.Utility...),
			POV:         segment.Observe,
			WinProb:     segment.WinProb,
		}
		out.Segments = append(out.Segments, converted)
		out.Stats.TotalKillsTarget += len(converted.Kills)
		out.Stats.TotalUtilityTarget += len(converted.Utility)
		for _, utility := range converted.Utility {
			if strings.EqualFold(utility.Type, "smoke") || strings.EqualFold(utility.Type, "smokegrenade") {
				out.Stats.TotalSmokesTarget++
			}
		}
		if converted.TickEnd > converted.TickStart && p.Tickrate > 0 {
			out.Stats.DurationSecondsTotal += float64(converted.TickEnd-converted.TickStart) / float64(p.Tickrate)
		}
	}
	out.Stats.KillsAfterFilters = out.Stats.TotalKillsTarget
	out.Stats.UtilityAfterFilters = out.Stats.TotalUtilityTarget
	out.Stats.SmokesAfterFilters = out.Stats.TotalSmokesTarget
	out.Stats.SegmentsCreated = len(out.Segments)
	return out
}

// SegmentsInEditorialOrder returns a copy ordered for rendering. Capture keeps
// RecordingPlan.Segments chronological so HLAE never seeks backwards.
func (p RecordingPlan) SegmentsInEditorialOrder() []RecordingSegment {
	orderedSegments := append([]RecordingSegment(nil), p.Segments...)
	if len(p.EditorialSegmentIDs) == len(p.Segments) {
		byID := make(map[string]RecordingSegment, len(p.Segments))
		for _, segment := range p.Segments {
			byID[segment.ID] = segment
		}
		orderedSegments = make([]RecordingSegment, 0, len(p.Segments))
		for _, id := range p.EditorialSegmentIDs {
			if segment, ok := byID[id]; ok {
				orderedSegments = append(orderedSegments, segment)
			}
		}
		if len(orderedSegments) != len(p.Segments) {
			orderedSegments = append(orderedSegments[:0], p.Segments...)
		}
	}
	return orderedSegments
}

// AccountIDFromSteamID64 converts a SteamID64 to the 32-bit account id used
// by CS2's spec_player_by_accountid command.
func AccountIDFromSteamID64(raw string) (uint32, error) {
	id, err := strconv.ParseUint(raw, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("parse steamid64: %w", err)
	}
	if id < steamID64AccountIDBase || id-steamID64AccountIDBase > uint64(^uint32(0)) {
		return 0, fmt.Errorf("steamid64 %q is outside account-id range", raw)
	}
	return uint32(id - steamID64AccountIDBase), nil
}

// Validate rejects plans that would generate ambiguous or unsafe scripts.
func (p RecordingPlan) Validate() error {
	if err := p.validateFullDemo(); err != nil {
		return err
	}
	if err := p.validatePasada(); err != nil {
		return err
	}
	if p.CaptureContract != CaptureContractVersion {
		return fmt.Errorf("capture_contract must be %q", CaptureContractVersion)
	}
	if p.KillPlanSchemaVersion != killplan.SchemaVersion {
		return fmt.Errorf("killplan_schema_version must be %q", killplan.SchemaVersion)
	}
	if p.DemoPath == "" {
		return fmt.Errorf("demo_path is required")
	}
	if len(p.DemoSHA256) != 64 {
		return fmt.Errorf("demo_sha256 must be a 64-character SHA-256")
	}
	for _, c := range p.DemoSHA256 {
		if !strings.ContainsRune("0123456789abcdef", c) {
			return fmt.Errorf("demo_sha256 must be lowercase hexadecimal")
		}
	}
	if p.DemoDurationTicks <= 0 {
		return fmt.Errorf("demo_duration_ticks must be positive")
	}
	if p.OutputDir == "" {
		return fmt.Errorf("output_dir is required")
	}
	if p.TargetAccountID == 0 {
		return fmt.Errorf("target_account_id is required")
	}
	accountID, err := AccountIDFromSteamID64(p.TargetSteamID64)
	if err != nil {
		return fmt.Errorf("target_steamid64: %w", err)
	}
	if p.TargetAccountID != accountID {
		return fmt.Errorf(
			"target_account_id %d does not match target_steamid64 %q (want %d)",
			p.TargetAccountID,
			p.TargetSteamID64,
			accountID,
		)
	}
	if p.Tickrate <= 0 {
		return fmt.Errorf("tickrate must be positive")
	}
	if len(p.Segments) == 0 {
		return fmt.Errorf("at least one segment is required")
	}
	if p.Stream.Mode == "" {
		return fmt.Errorf("stream mode is required")
	}
	if p.Stream.HUDMode != "" && !p.Stream.HUDMode.Valid() {
		return fmt.Errorf("stream hud_mode must be %q, %q, or %q", HUDModeGameplay, HUDModeClean, HUDModeDeathnotices)
	}
	if p.Stream.PortraitSafeKillfeed && p.Stream.HUDMode != HUDModeGameplay && p.Stream.HUDMode != HUDModeDeathnotices {
		return fmt.Errorf("stream portrait_safe_killfeed requires hud_mode %q or %q", HUDModeGameplay, HUDModeDeathnotices)
	}
	if p.Stream.FPS <= 0 || p.Stream.Width <= 0 || p.Stream.Height <= 0 {
		return fmt.Errorf("stream fps, width, and height must be positive")
	}
	if p.Stream.CRF < 1 || p.Stream.CRF > 51 {
		return fmt.Errorf("stream crf must be between 1 and 51")
	}
	if !ValidEncoder(p.Stream.Encoder) {
		return fmt.Errorf(
			"stream encoder must be %q, %q, %q, %q, or %q",
			EncoderDefault, EncoderLibx264, EncoderNVENC, EncoderAMF, EncoderQSV,
		)
	}
	if p.Stream.DeathnoticeSafeZoneX < 0 || p.Stream.DeathnoticeSafeZoneX > 1 {
		return fmt.Errorf("stream deathnotice_safe_zone_x must be between 0 and 1")
	}
	if p.Stream.DeathnoticeSafeZoneY < 0 || p.Stream.DeathnoticeSafeZoneY > 1 {
		return fmt.Errorf("stream deathnotice_safe_zone_y must be between 0 and 1")
	}
	if p.Stream.DeathnoticeLifetime < 0 || p.Stream.DeathnoticeLifetime > 10 {
		return fmt.Errorf("stream deathnotice_lifetime_seconds must be between 0 and 10")
	}
	seen := map[string]bool{}
	previousEnd := 0
	for i, s := range p.Segments {
		if s.ID == "" {
			return fmt.Errorf("segments[%d].id is required", i)
		}
		if err := artifacts.ValidateArtifactToken(fmt.Sprintf("segments[%d].id", i), s.ID); err != nil {
			return err
		}
		if seen[s.ID] {
			return fmt.Errorf("duplicate segment id %q", s.ID)
		}
		seen[s.ID] = true
		if s.TickStart <= 0 {
			return fmt.Errorf("segment %s tick_start must be positive", s.ID)
		}
		if s.TickEnd <= s.TickStart {
			return fmt.Errorf("segment %s tick_end must be greater than tick_start", s.ID)
		}
		recordStart := EffectiveRecordStartTick(s, p.Tickrate)
		if i > 0 && recordStart < previousEnd {
			return fmt.Errorf("segment %s capture window overlaps or is out of order", s.ID)
		}
		if err := p.validateObserve(i); err != nil {
			return err
		}
		if s.TickEnd > p.DemoDurationTicks {
			return fmt.Errorf("segment %s tick_end %d exceeds demo duration %d", s.ID, s.TickEnd, p.DemoDurationTicks)
		}
		for j, kill := range s.Kills {
			if kill.Tick < s.TickStart || kill.Tick > s.TickEnd {
				return fmt.Errorf("segment %s kills[%d] tick %d is outside segment bounds", s.ID, j, kill.Tick)
			}
		}
		for j, utility := range s.Utility {
			if utility.ThrowTick < s.TickStart || utility.ThrowTick > s.TickEnd {
				return fmt.Errorf("segment %s utility[%d] throw_tick %d is outside segment bounds", s.ID, j, utility.ThrowTick)
			}
		}
		previousEnd = s.TickEnd
	}
	if err := p.validateVictimReplays(seen); err != nil {
		return err
	}
	if err := p.validateSecondCameras(seen); err != nil {
		return err
	}
	if len(p.EditorialSegmentIDs) > 0 {
		if len(p.EditorialSegmentIDs) != len(p.Segments) {
			return fmt.Errorf("editorial_segment_ids must name every capture segment exactly once")
		}
		editorialSeen := make(map[string]bool, len(p.EditorialSegmentIDs))
		for i, id := range p.EditorialSegmentIDs {
			if !seen[id] {
				return fmt.Errorf("editorial_segment_ids[%d] names unknown segment %q", i, id)
			}
			if editorialSeen[id] {
				return fmt.Errorf("editorial_segment_ids contains duplicate segment %q", id)
			}
			editorialSeen[id] = true
		}
	}
	return nil
}

func normalizeStreamConfig(stream StreamConfig) StreamConfig {
	defaults := DefaultStreamConfig()
	if stream.Mode == "" {
		return defaults
	}
	if stream.HUDMode == "" {
		stream.HUDMode = defaults.HUDMode
	}
	if stream.FPS == 0 {
		stream.FPS = defaults.FPS
	}
	if stream.Width == 0 {
		stream.Width = defaults.Width
	}
	if stream.Height == 0 {
		stream.Height = defaults.Height
	}
	if stream.CRF == 0 {
		stream.CRF = defaults.CRF
	}
	if stream.PortraitSafeKillfeed && stream.HUDMode == HUDModeDeathnotices {
		if stream.DeathnoticeSafeZoneX == 0 {
			stream.DeathnoticeSafeZoneX = defaultDeathnoticeSafeZoneX
		}
		if stream.DeathnoticeSafeZoneY == 0 {
			stream.DeathnoticeSafeZoneY = defaultDeathnoticeSafeZoneY
		}
	}
	if stream.HUDMode == HUDModeDeathnotices || stream.PortraitSafeKillfeed {
		if stream.DeathnoticeLifetime == 0 {
			stream.DeathnoticeLifetime = defaultDeathnoticeLifetimeSeconds
		}
	}
	return stream
}

// SegmentOutputPath returns the preferred output file path for a segment.
func (p RecordingPlan) SegmentOutputPath(segmentID string) string {
	ext := ".mp4"
	if p.Stream.Mode == StreamModeTGASequence {
		ext = ""
	}
	return filepath.Join(p.OutputDir, segmentID+ext)
}
