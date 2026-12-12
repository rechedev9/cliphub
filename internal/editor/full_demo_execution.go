package editor

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/pathguard"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/subtitles"
)

// FullDemoExecution is an attempt-local materialization of a durable approval.
// Paths live here only; approved/effective documents contain immutable refs.
type FullDemoExecution struct {
	Previous      *FullDemoPrevious    `json:"previous,omitempty"`
	HUDTelemetry  *FullDemoLocalHUD    `json:"hud_telemetry,omitempty"`
	Radar         *FullDemoLocalRadar  `json:"radar,omitempty"`
	SchemaVersion string               `json:"schema_version"`
	Approved      recapplan.Snapshot   `json:"approved"`
	Assets        []FullDemoLocalMedia `json:"assets"`
	VoiceTracks   []FullDemoLocalVoice `json:"voice_tracks"`
	// Subtitles is the team comms transcript the approved plan burns, on the demo's tick clock.
	Subtitles *subtitles.Track `json:"subtitles,omitempty"`
}

type FullDemoLocalHUD struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
}

type FullDemoHUDEvidence struct {
	RendererVersion string `json:"renderer_version"`
	Theme           string `json:"theme"`
	DemoSHA256      string `json:"demo_sha256"`
	TelemetrySHA256 string `json:"telemetry_sha256"`
	SnapshotCount   int    `json:"snapshot_count"`
}

type FullDemoLocalMedia struct {
	Ref  recapplan.AssetRef `json:"ref"`
	Path string             `json:"path"`
}

type FullDemoLocalVoice struct {
	SteamID64  string `json:"steamid64"`
	StorageKey string `json:"storage_key"`
	SHA256     string `json:"sha256"`
	Path       string `json:"path"`
}

type FullDemoMusicInterval struct {
	TimelineIndex int   `json:"timeline_index"`
	StartSample   int64 `json:"playlist_start_sample"`
	EndSample     int64 `json:"playlist_end_sample"`
}

type FullDemoTrackLevel struct {
	SourceSHA256    string              `json:"source_sha256,omitempty"`
	ReferenceFilter string              `json:"reference_filter,omitempty"`
	Ref             string              `json:"ref"`
	Role            string              `json:"role"`
	Measurement     LoudnessMeasurement `json:"measurement"`
	AppliedGainDB   float64             `json:"applied_gain_db"`
	Policy          string              `json:"policy"`
}

type FullDemoRenderEvidence struct {
	HUD         *FullDemoHUDEvidence         `json:"hud,omitempty"`
	Transitions []FullDemoTransitionEvidence `json:"transitions,omitempty"`
	Delivery    *FullDemoDeliveryEvidence    `json:"delivery"`
	// CaptureTailPads lists the rounds whose segment clip lacks a bounded number
	// of trailing frames; each item video clones exactly that shortfall.
	CaptureTailPads []recording.FullDemoTailPad `json:"capture_tail_pads,omitempty"`
	// BumperPads lists the bumpers whose video lacks a bounded number of
	// trailing frames; each bumper item clones exactly that shortfall.
	BumperPads      []FullDemoBumperPad      `json:"bumper_pads,omitempty"`
	SchemaVersion   string                   `json:"schema_version"`
	Approved        recapplan.Snapshot       `json:"approved"`
	Effective       recapplan.Document       `json:"effective"`
	MusicIntervals  []FullDemoMusicInterval  `json:"music_intervals"`
	TrackLevels     []FullDemoTrackLevel     `json:"track_levels"`
	ProgramLoudness *ProgramLoudnessEvidence `json:"program_loudness"`
	SecondCamera    []FullDemoCameraEvidence `json:"second_camera,omitempty"`
}

type fullDemoRenderContext struct {
	videoFingerprint string
	hud              *customhud.Timeline
	radar            *fullDemoRadar
	cameras          map[int64]fullDemoCameraShot
	execution        FullDemoExecution
	recording        recording.RecordingResult
	ffmpeg           string
	workDir          string
	voicePaths       []string
	preparedInputs   []string
}

func readFullDemoExecution(ctx context.Context, path, outDir, publishDir string) (*FullDemoExecution, error) {
	if path == "" {
		return nil, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("open Full Demo execution: %w", err)
	}
	defer f.Close()
	var execution FullDemoExecution
	decoder := json.NewDecoder(io.LimitReader(f, 8<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&execution); err != nil {
		return nil, fmt.Errorf("decode Full Demo execution: %w", err)
	}
	if decoder.Decode(new(any)) != io.EOF {
		return nil, fmt.Errorf("full demo execution must contain one bounded JSON document")
	}
	if execution.SchemaVersion != "1.0" {
		return nil, fmt.Errorf("unsupported Full Demo execution version")
	}
	if err := execution.Approved.Validate(); err != nil {
		return nil, err
	}
	if s := execution.Approved.Document.Options.Subtitles; execution.Subtitles != nil && (s == nil || !s.Enabled) {
		return nil, fmt.Errorf("full demo subtitles differ from approval")
	}
	refs := execution.Approved.Document.Options.AssetReferences()
	if len(execution.Assets) != len(refs) || len(execution.VoiceTracks) > 64 {
		return nil, fmt.Errorf("full demo materialized input count differs")
	}
	inputs := []pathguard.Input{{Flag: "Full Demo execution", Path: path}}
	if execution.Approved.Document.Options.Overlays.HUDTheme != "" {
		if execution.HUDTelemetry == nil {
			return nil, fmt.Errorf("custom HUD requires materialized demo telemetry")
		}
		if err := verifyFullDemoLocalFile(ctx, execution.HUDTelemetry.Path, execution.HUDTelemetry.SHA256); err != nil {
			return nil, err
		}
		inputs = append(inputs, pathguard.Input{Flag: "Full Demo HUD telemetry", Path: execution.HUDTelemetry.Path})
	} else if execution.HUDTelemetry != nil {
		return nil, fmt.Errorf("native HUD execution must not carry custom telemetry")
	}
	radarInputs, err := verifyFullDemoRadar(ctx, execution)
	if err != nil {
		return nil, err
	}
	inputs = append(inputs, radarInputs...)
	seen := map[string]bool{}
	for _, media := range execution.Assets {
		if !slices.Contains(refs, media.Ref) || seen[media.Ref.ID] {
			return nil, fmt.Errorf("full demo asset differs from its approval")
		}
		seen[media.Ref.ID] = true
		if err := verifyFullDemoLocalFile(ctx, media.Path, media.Ref.SHA256); err != nil {
			return nil, err
		}
		inputs = append(inputs, pathguard.Input{Flag: "Full Demo media", Path: media.Path})
	}
	for _, voice := range execution.VoiceTracks {
		if seen[voice.StorageKey] || voice.StorageKey == "" || voice.SteamID64 == "" {
			return nil, fmt.Errorf("invalid Full Demo voice track identity")
		}
		seen[voice.StorageKey] = true
		if err := verifyFullDemoLocalFile(ctx, voice.Path, voice.SHA256); err != nil {
			return nil, err
		}
		inputs = append(inputs, pathguard.Input{Flag: "Full Demo voice", Path: voice.Path})
	}
	voiceExpected := execution.Approved.Document.Options.Audio.Voice.Enabled && execution.Approved.Document.Voice.Availability == "available"
	if voiceExpected != (len(execution.VoiceTracks) > 0) {
		return nil, fmt.Errorf("full demo materialized voice differs from its approved availability")
	}
	if prior := execution.Previous; prior != nil && prior.Path != "" {
		inputs = append(inputs, pathguard.Input{Flag: "previous Full Demo", Path: prior.Path})
	}
	for _, root := range []string{outDir, publishDir} {
		if err := pathguard.RejectInputsWithinDirectory(root, inputs...); err != nil {
			return nil, err
		}
	}
	return &execution, nil
}

func verifyFullDemoLocalFile(ctx context.Context, path, hash string) error {
	if !filepath.IsAbs(path) || len(hash) != 64 {
		return fmt.Errorf("full demo media requires an absolute local path and SHA-256")
	}
	store, err := storage.NewLocal(filepath.Dir(path))
	if err != nil {
		return err
	}
	return mediaassets.VerifyContent(ctx, store, filepath.Base(path), hash, 8<<30)
}

const fullDemoInputVerifyJobs = 4

func verifyFullDemoCapturedInputs(ctx context.Context, artifacts []recording.RecordingArtifact, baseDir, ffprobePath string, dryRun bool) error {
	type input struct {
		index     int
		path      string
		hash      string
		segmentID string
	}
	var inputs []input
	for i, artifact := range artifacts {
		if artifact.Role == "segment" && artifact.Type == "video" {
			inputs = append(inputs, input{i, resolvePath(baseDir, artifact.Path), artifact.ContentSHA256, artifact.SegmentID})
		}
	}
	if len(inputs) == 0 {
		return nil
	}
	if !dryRun && ffprobePath == "" {
		return fmt.Errorf("ffprobe is required to check Full Demo source frames")
	}
	jobs := fullDemoInputVerifyJobs
	if jobs > len(inputs) {
		jobs = len(inputs)
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var (
		wg       sync.WaitGroup
		once     sync.Once
		firstErr error
	)
	sem := make(chan struct{}, jobs)
	for i := range inputs {
		wg.Add(1)
		sem <- struct{}{}
		go func(in input) {
			defer wg.Done()
			defer func() { <-sem }()
			if err := verifyFullDemoLocalFile(ctx, in.path, in.hash); err != nil {
				once.Do(func() {
					firstErr = fmt.Errorf("verify captured segment content: %w", err)
					cancel()
				})
				return
			}
			if dryRun {
				return
			}
			probe := recording.RecordingArtifact{Path: in.path}
			recording.ProbeArtifact(ctx, ffprobePath, &probe)
			if probe.ProbeError != "" {
				once.Do(func() {
					firstErr = fmt.Errorf("probe Full Demo source %s: %s", in.segmentID, probe.ProbeError)
					cancel()
				})
				return
			}
			artifacts[in.index].FrameCount = probe.FrameCount
			artifacts[in.index].FrameRate = probe.FrameRate
		}(inputs[i])
	}
	wg.Wait()
	return firstErr
}

func (e FullDemoExecution) assetPath(ref recapplan.AssetRef) (string, error) {
	for _, media := range e.Assets {
		if media.Ref == ref {
			return media.Path, nil
		}
	}
	return "", fmt.Errorf("full_demo_asset_missing: %s", ref.ID)
}

func attachFullDemoExecution(manifest *Manifest, result recording.RecordingResult, execution *FullDemoExecution, ffmpeg string) error {
	if execution == nil {
		if result.Plan.FullDemo != nil {
			return fmt.Errorf("full demo capture requires its approved execution document")
		}
		return nil
	}
	if len(manifest.Shorts) != 1 || !isFullDemoNative(manifest.Preset, manifest.OutputFormat, manifest.CompileSegments) {
		return fmt.Errorf("full demo execution requires one existing landscape native compilation")
	}
	if err := recording.ValidateUploadResult(result); err != nil {
		return err
	}
	d := execution.Approved.Document
	// Admission normally enforces this policy. Keep the renderer defensive so a
	// replayed task or a future caller cannot restore a long-video music bed or
	// retired manual capture settings behind that boundary.
	if err := d.Options.ValidateCurrentFullDemoPolicy(); err != nil {
		return fmt.Errorf("full demo plan requires reapproval: %w", err)
	}
	if result.Plan.FullDemo == nil || result.Plan.DemoSHA256 != d.Input.DemoSHA256 || result.Plan.TargetSteamID64 != d.Input.TargetSteamID64 || result.Plan.Stream.FullDemoCapture != d.Options.Capture || !slices.Equal(result.Plan.FullDemo.Crosshairs, d.Crosshairs) {
		return fmt.Errorf("pov_contract_failed: recorded source differs from the approved Full Demo profile")
	}
	for _, round := range d.Rounds {
		covered := false
		for _, segment := range result.Plan.Segments {
			if segment.ID == round.ID && segment.TickStart <= round.RequestedStartTick && segment.TickEnd >= round.RequestedEndTick {
				covered = true
				break
			}
		}
		if !covered {
			return fmt.Errorf("recording_not_reusable: expanded round %s requires capture", round.ID)
		}
	}
	effective, err := recapplan.ApplyCertifiedEnds(execution.Approved, result.FullDemoEvidence.CertifiedEnds)
	if err != nil {
		return err
	}
	planned := effective.SecondCamera
	if effective, err = recapplan.WithCameraEvidence(effective, result.UsableFullDemoCameras(effective)); err != nil {
		return err
	}
	pads, err := result.FullDemoTailPads(effective)
	if err != nil {
		return recording.MarkNotReusable(err)
	}
	short := &manifest.Shorts[0]
	evidence := &FullDemoRenderEvidence{SchemaVersion: "1.0", Approved: execution.Approved, Effective: effective, CaptureTailPads: pads, MusicIntervals: []FullDemoMusicInterval{}, TrackLevels: []FullDemoTrackLevel{}}
	short.FullDemo = evidence
	short.fullDemo = &fullDemoRenderContext{execution: *execution, recording: result, ffmpeg: ffmpeg, workDir: filepath.Join(manifest.OutputDir, "full-demo-media")}
	if d.Options.Overlays.HUDTheme != "" {
		if execution.HUDTelemetry == nil {
			return fmt.Errorf("custom HUD requires demo telemetry")
		}
		hud, err := customhud.Load(execution.HUDTelemetry.Path)
		if err != nil {
			return err
		}
		if hud.DemoSHA256 != d.Input.DemoSHA256 || hud.TargetSteamID != d.Input.TargetSteamID64 || hud.TickRate != d.Clock.TickRate {
			return fmt.Errorf("custom HUD telemetry differs from the approved demo or player")
		}
		short.fullDemo.hud = &hud
		evidence.HUD = &FullDemoHUDEvidence{RendererVersion: customhud.Version, Theme: d.Options.Overlays.HUDTheme, DemoSHA256: hud.DemoSHA256, TelemetrySHA256: execution.HUDTelemetry.SHA256, SnapshotCount: len(hud.Snapshots)}
	}
	if d.Options.Capture.ClipHubRadar {
		if execution.Radar == nil {
			return fmt.Errorf("ClipHub radar requires radar tracks")
		}
		radar, err := loadFullDemoRadar(*execution.Radar, d)
		if err != nil {
			return err
		}
		short.fullDemo.radar = radar
	}
	short.DurationSeconds = float64(effective.Timeline[len(effective.Timeline)-1].EndFrame) / recapplan.OutputFPS
	short.AudioNormalize = false
	short.VoiceTracks, short.MusicPath = nil, ""
	short.Effects = nil
	if !d.Options.Overlays.Roster {
		short.FullDemoIntroImagePath = ""
	}
	if !d.Options.Overlays.Scoreboard {
		short.FullDemoOutroImagePath = ""
	}
	if (d.Options.Overlays.Roster && short.FullDemoIntroImagePath == "") || (d.Options.Overlays.Scoreboard && short.FullDemoOutroImagePath == "") {
		return fmt.Errorf("full_demo_asset_missing: selected roster or scoreboard overlay is unavailable")
	}
	// The outro window reads the projected kill cues, so project first.
	if err := projectFullDemoTimeline(short, effective); err != nil {
		return err
	}
	short.Effects = generatedFullDemoOverlayEffects(*short)
	story, err := fullDemoStoryOverlayEffects(manifest, *short)
	if err != nil {
		return err
	}
	short.Effects = append(short.Effects, story...)
	if err := attachFullDemoSecondCamera(short, planned, filepath.Dir(manifest.RecordingResult)); err != nil {
		return err
	}
	short.Title = fmt.Sprintf("%s — %s | Full match POV", short.Player, short.Map)
	short.Headline, short.Label = short.Title, short.Title
	short.Hashtags = []string{"#CS2", "#FullDemo"}
	short.Caption = fmt.Sprintf("%s on %s. %d chronological rounds, including rounds without kills.", short.Player, short.Map, len(effective.Rounds))
	if len(execution.VoiceTracks) > 0 && d.Options.Audio.Voice.Gain > 0 {
		short.Caption += " Team communications from the demo."
	}
	if _, ok := d.Options.IntroBumper(); ok {
		short.Caption += " Opens with a channel intro."
	}
	if _, ok := fullDemoHookItem(effective); ok {
		short.Caption += " Starts with a black-and-white cinematic teaser of the best play."
	}
	if _, ok := d.Options.SponsorBumper(); ok {
		short.Caption += " Includes a sponsor video."
	}
	if _, ok := d.Options.OutroBumper(); ok {
		short.Caption += " Ends with a channel outro."
	}
	for _, asset := range d.Assets {
		if asset.Attribution != "" {
			short.Caption += "\n" + strings.TrimSpace(asset.Attribution)
		}
	}
	// The command is materialized from this exact effective document at render
	// time after lossless audio buses and sponsor inputs have been prepared.
	short.FFmpegCommand = buildFullDemoCompilationCommand(ffmpeg, *short)
	if short.CoverPath != "" {
		short.CoverCommand = BuildCoverFFmpegCommand(ffmpeg, *short)
	}
	if short.CoverSheetPath != "" {
		short.CoverSheetCommand = BuildCoverSheetFFmpegCommand(ffmpeg, *short)
	}
	return nil
}

// Project the canonical frame timeline into the existing Library metadata.
// Split rounds retain their source identity and never invent a kill at an ad.
func projectFullDemoTimeline(short *ShortEdit, d recapplan.Document) error {
	sources := map[string]ShortPart{}
	for _, part := range short.Parts {
		sources[part.SegmentID] = part
	}
	short.Parts, short.Kills = []ShortPart{}, []KillCue{}
	for _, item := range d.Timeline {
		if item.Role != "round" || item.IsHook() {
			continue
		}
		part, ok := sources[item.SourceRef]
		if !ok {
			return fmt.Errorf("full demo metadata lacks round input %s", item.SourceRef)
		}
		part.DurationSeconds = float64(item.EndFrame-item.StartFrame) / recapplan.OutputFPS
		part.TimelineStartSeconds = float64(item.StartFrame) / recapplan.OutputFPS
		part.GapBeforeSeconds = 0
		part.TickStart = item.SourceStartTick + int((item.SourceOffsetFrames*int64(d.Clock.TickRate)+recapplan.OutputFPS/2)/recapplan.OutputFPS)
		part.TickEnd = min(item.SourceEndTick, part.TickStart+int(((item.EndFrame-item.StartFrame)*int64(d.Clock.TickRate)+recapplan.OutputFPS/2)/recapplan.OutputFPS))
		for _, segment := range short.fullDemo.recording.Plan.Segments {
			if segment.ID == part.SegmentID {
				part.CaptureTickStart, part.CaptureTickEnd = segment.TickStart, short.fullDemo.recording.FullDemoEvidence.CertifiedEnds[segment.ID]
			}
		}
		part.Kills = []KillCue{}
		for _, round := range d.Rounds {
			if round.ID != item.SourceRef {
				continue
			}
			for _, kill := range round.Kills {
				frame, err := recapplan.TickFrames(kill.Tick-round.RequestedStartTick, d.Clock.TickRate)
				if err != nil {
					return err
				}
				if frame < item.SourceOffsetFrames || frame >= item.SourceOffsetFrames+item.EndFrame-item.StartFrame {
					continue
				}
				cue := KillCue{Tick: kill.Tick, TimeSeconds: float64(frame-item.SourceOffsetFrames) / recapplan.OutputFPS, Weapon: kill.Weapon, Victim: kill.Victim.NameInDemo, Headshot: kill.Headshot, Wallbang: kill.Wallbang}
				part.Kills = append(part.Kills, cue)
				cue.TimeSeconds += part.TimelineStartSeconds
				short.Kills = append(short.Kills, cue)
			}
		}
		short.Parts = append(short.Parts, part)
	}
	short.KillCount = len(short.Kills)
	short.CoverTimeSeconds = coverTimeSeconds(short.Kills, short.DurationSeconds)
	// The cover is a gameplay frame, never a bumper. Bumpers can sit back to
	// back (a one-round program plays the sponsor right before the outro), so
	// the fallback is the nearest round frame rather than the frame next to
	// the item that captured the cover.
	for i, item := range d.Timeline {
		if item.Role == "round" || short.CoverTimeSeconds < float64(item.StartFrame)/60 || short.CoverTimeSeconds >= float64(item.EndFrame)/60 {
			continue
		}
		short.CoverTimeSeconds = fullDemoCoverRoundFallback(d.Timeline, i)
		break
	}
	return nil
}

// fullDemoCoverRoundFallback returns the last frame of the closest round before
// timeline item i, or the first frame of the closest round after it when no
// round precedes it (an intro bumper starts at frame 0).
func fullDemoCoverRoundFallback(items []recapplan.TimelineItem, i int) float64 {
	for j := i - 1; j >= 0; j-- {
		if items[j].Role == "round" {
			return float64(items[j].EndFrame-1) / recapplan.OutputFPS
		}
	}
	for j := i + 1; j < len(items); j++ {
		if items[j].Role == "round" {
			return float64(items[j].StartFrame) / recapplan.OutputFPS
		}
	}
	return float64(items[i].StartFrame) / recapplan.OutputFPS
}
