// Package editor builds local 9:16 short edits from recorder segment clips.
package editor

import (
	"github.com/rechedev9/cliphub/internal/demooverlay"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/overlaylang"
	"github.com/rechedev9/cliphub/internal/recording"
)

const (
	// EffectsPresetViralUltraClean is the effects pack bundled into viral-60-clean.
	EffectsPresetViralUltraClean = "viral-ultra-clean"

	// EffectsPresetViralAggressive is the saturated grade + headshot chroma pack.
	EffectsPresetViralAggressive = "viral-aggressive"

	// EffectsPresetGameplayNative leaves the captured CS2 frame ungraded so
	// radar, health, ammo, and killfeed stay as the game drew them.
	EffectsPresetGameplayNative = "gameplay-native"

	// EffectsPresetExternal marks manifests rendered from a user script path.
	EffectsPresetExternal = "external"
)

const (
	// DefaultVideoCRF keeps the historical editor quality/speed tradeoff.
	DefaultVideoCRF = 18

	// DefaultVideoPreset keeps the historical x264 speed setting.
	DefaultVideoPreset = "fast"

	// StandardVideoCRF is the quality setting for viral-60-clean.
	StandardVideoCRF = 16

	// LongVideoCRF is the gameplay-pov-60 setting: a Full Demo runs past 15 minutes at
	// 1080p60, so it trades a small SSIM loss for a much smaller file.
	LongVideoCRF = 18

	// StandardVideoPreset is the x264 speed/quality setting for viral-60-clean.
	StandardVideoPreset = "slow"

	// VideoEncoderNVENC selects h264_nvenc for final renders when FFmpeg supports it.
	VideoEncoderNVENC = recording.EncoderNVENC
	VideoEncoderAMF   = recording.EncoderAMF
)

const (
	OutputFormatShort9x16     = "short-9x16"
	OutputFormatLandscape16x9 = "landscape-16x9"

	KillEffectClean       = "clean"
	KillEffectPunchIn     = "punch-in"
	KillEffectVelocity    = "velocity"
	KillEffectFreezeFlash = "freeze-flash"
	KillEffectShake       = "shake"
	KillEffectGlitch      = "glitch"

	TransitionCut      = "cut"
	TransitionFlash    = "flash"
	TransitionWhip     = "whip"
	TransitionDip      = "dip"
	TransitionGlitch   = "glitch"
	TransitionZoomWhip = "zoom-whip"

	HookModeNone     = "none"
	HookModeBestKill = "best_kill"
	HookModeText     = "text"
)

type Config struct {
	ImpactSound           bool
	FullDemoExecutionPath string
	RecordingResultPath   string
	KillPlanPath          string
	OutputDir             string
	PublishDir            string
	Preset                string
	EffectsPath           string
	EffectsPreset         string
	MusicPath             string
	NarrationAudio        string
	NarrationPath         string
	RhythmPath            string
	OutputFormat          string
	KillEffect            string
	Transition            string
	Intro                 bool
	Outro                 bool
	// IntroText and OutroText customize the intro/outro overlay card text;
	// empty falls back to the generated headline (intro) or "ClipHub"
	// (outro). Neither auto-enables its bookend.
	IntroText string
	OutroText string
	// HookText draws the generated headline over the first ~2s of each short.
	HookText     bool
	HookMode     string
	HookVariants []string
	KillCounter  bool
	// KillfeedOverlay re-overlays the source's kill notices near the top of
	// the frame, so the killfeed survives the 9:16 center crop. Only applies
	// to presets whose capture actually shows a killfeed.
	KillfeedOverlay bool
	// CenteredKillfeed draws the target's kill notices from the kill plan,
	// centered near the top of a 9:16 frame, instead of the captured ones.
	CenteredKillfeed bool
	// TailTrimSeconds ends each kill clip this many seconds after its final
	// kill, cutting the recorded quit-tick dead air. Zero disables trimming.
	TailTrimSeconds   float64
	OutputFPS         int
	CompileSegments   bool
	LineupCatalogPath string
	SegmentIDs        []string
	Limit             int
	RankMoments       bool
	VideoCRF          int
	VideoPreset       string
	VideoEncoder      string
	// Threads caps the FFmpeg encoder threads for each render; 0 lets FFmpeg
	// pick its own default.
	Threads        int `json:"threads,omitempty"`
	HQFilters      bool
	AudioNormalize bool
	QualityChecks  bool
	CoverSheets    bool
	// CoverSheetsSet distinguishes an explicit CLI decision from callers that
	// leave this option to the selected render preset.
	CoverSheetsSet bool
	// CoverFirstFrame freezes the cover frame (the frame at CoverTimeSeconds)
	// over the first frames of each rendered short, so YouTube's Shorts
	// thumbnail frame selector can pick the cover without a separate upload.
	// Duration and audio are untouched.
	CoverFirstFrame   bool
	TemporalSmoothing bool
	FFmpegPath        string
	FFprobePath       string
	DisableCovers     bool
	SkipExisting      bool
	DryRun            bool
	// RenderJobs caps how many shorts render concurrently; 0 selects an
	// automatic limit based on available CPUs.
	RenderJobs int
	// MusicVolume is the gain applied to the mixed music track, in (0,1];
	// 0 means unset and keeps the default 1.0 balance.
	MusicVolume float64
	// GameVolume is the gain applied to captured game audio when music is
	// mixed, in [0,1]. Nil keeps the historical 0.20 duck.
	GameVolume *float64
	// VoiceVolume is the gain applied to each POV-team comms track, in [0,1].
	// Nil keeps the historical 0.85 gain.
	VoiceVolume *float64
	// VoiceDir holds POV-team Ogg tracks from `zv demo voice --extract`.
	VoiceDir string
	// KeyDropFamily selects the affiliate catalog (KEYDROP, CSGOSKINS).
	KeyDropFamily string
	// KeyDropStyle enables the sponsor plate (operator, classic, tigerr, jcorko).
	KeyDropStyle string
	// KeyDropCode is drawn on the plate; empty defaults to ZACKCSGO.
	KeyDropCode string
	// KeyDropPositionY is the plate center as a fraction of frame height.
	KeyDropPositionY *float64
	// KeyDropStartSeconds / KeyDropEndSeconds bound plate visibility on the short.
	KeyDropStartSeconds *float64
	KeyDropEndSeconds   *float64
	// FullDemoOverlayPath is a demooverlay.Document JSON used only for the
	// landscape native POV compilation.
	FullDemoOverlayPath string
	// OverlayAssetsDir points at per-source Full Demo background plates.
	OverlayAssetsDir string
	// ProgressOutPath is an optional JSON status file updated during render.
	ProgressOutPath string
	// VictimReplay appends each Short's victim POV clip when the capture has one.
	VictimReplay bool
	// VictimReplaySpeed is 0.25, 0.5 or 1; 0 keeps the default half speed.
	VictimReplaySpeed float64
	// PlayBadges names each play's clutch, ace or multikill on screen.
	PlayBadges bool
	// StatsCardPath is a StatsCard JSON drawn at the end of a 9:16 Short.
	StatsCardPath string
	// PlayerCardsPath is a playercard.Request JSON: the cards that open, close and cover a one-player 9:16 Short.
	PlayerCardsPath string
	OverlayLanguage overlaylang.Language
	// WinProbability shows each side's post-plant round-win chance from the kill plan.
	WinProbability bool
	// PlayerLabels and GrenadeTrails draw names, health and team grenade paths over the gameplay
	// from WorldTrackPath, the worldoverlay.Track the render worker sampled from the demo.
	PlayerLabels   bool
	GrenadeTrails  bool
	WorldTrackPath string
	// VerticalHUD draws the 9:16 scoreboard and alive counter from VerticalHUDTrackPath, the
	// customhud.VerticalTrack the render worker read, in the VerticalHUDTheme catalog design.
	VerticalHUD          bool
	VerticalHUDTheme     string
	VerticalHUDTrackPath string
	// Watermark and SponsorBanner are the brand kit images; their Path is the uploaded file.
	Watermark     *BrandWatermark
	SponsorBanner *SponsorBanner
	SubscribeCard *SubscribeCard
	// Radar draws ClipHub's radar from RadarTrackPath, the radaroverlay.Track the render worker read,
	// over the map art in RadarImagePath (and RadarLowerImagePath for a two-level map).
	Radar               bool
	RadarPosition       string
	RadarSize           string
	RadarOpacity        float64
	RadarTrackPath      string
	RadarImagePath      string
	RadarLowerImagePath string
	// SubtitlesPath is the subtitles.Track of the team comms the render worker wrote.
	SubtitlesPath string
}

type ManifestOptions struct {
	phonk               phonkTrack
	cinemaProbe         func([]ShortPart) []cinemaShot
	ImpactSound         bool
	RecordingResultPath string
	KillPlanPath        string
	OutputDir           string
	PublishDir          string
	Preset              string
	EffectsPath         string
	EffectsPreset       string
	MusicPath           string
	RhythmPath          string
	OutputFormat        string
	KillEffect          string
	Transition          string
	Intro               bool
	Outro               bool
	IntroText           string
	OutroText           string
	HookText            bool
	HookMode            string
	HookVariants        []string
	KillCounter         bool
	KillfeedOverlay     bool
	CenteredKillfeed    bool
	TailTrimSeconds     float64
	OutputFPS           int
	CompileSegments     bool
	VictimReplay        bool
	VictimReplaySpeed   float64
	Overlays            ShortOverlays
	LineupCatalogPath   string
	SegmentIDs          []string
	Limit               int
	RankMoments         bool
	VideoCRF            int
	VideoPreset         string
	VideoEncoder        string
	// Threads caps the FFmpeg encoder threads for each render; 0 lets FFmpeg
	// pick its own default.
	Threads           int `json:"threads,omitempty"`
	HQFilters         bool
	AudioNormalize    bool
	QualityChecks     bool
	CoverSheets       bool
	CoverSheetsSet    bool
	CoverFirstFrame   bool
	TemporalSmoothing bool
	FFmpegPath        string
	CoversEnabled     bool
	SkipExisting      bool
	// MusicVolume is the gain applied to the mixed music track, in (0,1];
	// 0 means unset and keeps the default 1.0 balance.
	MusicVolume float64
	// GameVolume is the gain applied to captured game audio when music is
	// mixed, in [0,1]. Nil keeps the historical 0.20 duck.
	GameVolume *float64
	// VoiceVolume is the gain applied to each POV-team comms track, in [0,1].
	// Nil keeps the historical 0.85 gain.
	VoiceVolume *float64
	VoiceDir    string
	// KeyDropFamily selects the affiliate catalog (KEYDROP, CSGOSKINS).
	KeyDropFamily string
	// KeyDropStyle enables the sponsor plate (operator, classic, tigerr, jcorko).
	KeyDropStyle string
	// KeyDropCode is drawn on the plate; empty defaults to ZACKCSGO.
	KeyDropCode string
	// KeyDropPositionY is the plate center as a fraction of frame height.
	KeyDropPositionY *float64
	// KeyDropStartSeconds / KeyDropEndSeconds bound plate visibility on the short.
	KeyDropStartSeconds *float64
	KeyDropEndSeconds   *float64
	// KeyDropImagePath is a pre-composited plate PNG with the live code.
	// Empty means the plate is materialized during effects evaluation.
	KeyDropImagePath string
	// FullDemoOverlay attaches the landscape intro roster and outro scoreboard.
	FullDemoOverlay        *demooverlay.Document
	FullDemoIntroImagePath string
	FullDemoOutroImagePath string
	OverlayAssetsDir       string
	KillPlan               *killplan.Plan
	// KillfeedFrameProbe loads a source frame for per-kill killfeed crop
	// measurement; nil keeps the static crop defaults.
	KillfeedFrameProbe killfeedWindowProbe
}

type Manifest struct {
	Preset            string      `json:"preset"`
	RecordingResult   string      `json:"recording_result"`
	KillPlan          string      `json:"killplan,omitempty"`
	OutputDir         string      `json:"output_dir"`
	PublishDir        string      `json:"publish_dir"`
	GalleryPath       string      `json:"gallery_path"`
	SummaryPath       string      `json:"summary_path"`
	SegmentFilter     []string    `json:"segment_filter,omitempty"`
	Limit             int         `json:"limit,omitempty"`
	RankMoments       bool        `json:"rank_moments,omitempty"`
	SkipExisting      bool        `json:"skip_existing,omitempty"`
	EffectsPath       string      `json:"effects_path,omitempty"`
	EffectsPreset     string      `json:"effects_preset,omitempty"`
	MusicPath         string      `json:"music_path,omitempty"`
	MusicVolume       float64     `json:"music_volume,omitempty"`
	GameVolume        *float64    `json:"game_volume,omitempty"`
	VoiceVolume       *float64    `json:"voice_volume,omitempty"`
	VoiceDir          string      `json:"voice_dir,omitempty"`
	RhythmPath        string      `json:"rhythm_path,omitempty"`
	OutputFormat      string      `json:"output_format,omitempty"`
	KillEffect        string      `json:"kill_effect,omitempty"`
	Transition        string      `json:"transition,omitempty"`
	Intro             bool        `json:"intro,omitempty"`
	Outro             bool        `json:"outro,omitempty"`
	IntroText         string      `json:"intro_text,omitempty"`
	OutroText         string      `json:"outro_text,omitempty"`
	HookText          bool        `json:"hook_text,omitempty"`
	HookMode          string      `json:"hook_mode,omitempty"`
	HookVariants      []string    `json:"hook_variants,omitempty"`
	KillCounter       bool        `json:"kill_counter,omitempty"`
	KillfeedOverlay   bool        `json:"killfeed_overlay,omitempty"`
	CenteredKillfeed  bool        `json:"centered_killfeed,omitempty"`
	TailTrimSeconds   float64     `json:"tail_trim_seconds,omitempty"`
	OutputFPS         int         `json:"output_fps,omitempty"`
	CompileSegments   bool        `json:"compile_segments,omitempty"`
	LineupCatalogPath string      `json:"lineup_catalog_path,omitempty"`
	UnmatchedSmokes   string      `json:"unmatched_smokes,omitempty"`
	VideoCRF          int         `json:"video_crf,omitempty"`
	VideoPreset       string      `json:"video_preset,omitempty"`
	VideoEncoder      string      `json:"video_encoder,omitempty"`
	Threads           int         `json:"threads,omitempty"`
	HQFilters         bool        `json:"hq_filters,omitempty"`
	AudioNormalize    bool        `json:"audio_normalize,omitempty"`
	QualityChecks     bool        `json:"quality_checks,omitempty"`
	CoverSheets       bool        `json:"cover_sheets,omitempty"`
	CoverFirstFrame   bool        `json:"cover_first_frame,omitempty"`
	TemporalSmoothing bool        `json:"temporal_smoothing,omitempty"`
	CoversEnabled     bool        `json:"covers_enabled"`
	Shorts            []ShortEdit `json:"shorts"`
	Warnings          []string    `json:"warnings,omitempty"`
	fullDemoOverlay   *demooverlay.Document
	overlayAssetsDir  string

	demoFacts DemoFacts
}

type ShortEdit struct {
	killfeedProbeMS int64
	redlineASS      string
	cinemaMotion    []cinemaShot
	Phonk           *PhonkMix               `json:"phonk,omitempty"`
	ImpactSound     bool                    `json:"impact_sound,omitempty"`
	FullDemo        *FullDemoRenderEvidence `json:"full_demo,omitempty"`
	fullDemo        *fullDemoRenderContext
	Index           int `json:"index"`
	// SegmentOrdinal and SegmentTotal position this clip among the rendered
	// batch so transition-flash dip-to-white fades apply only at real cuts.
	SegmentOrdinal  int                         `json:"segment_ordinal,omitempty"`
	SegmentTotal    int                         `json:"segment_total,omitempty"`
	SegmentID       string                      `json:"segment_id"`
	Preset          string                      `json:"preset,omitempty"`
	Player          string                      `json:"player"`
	Map             string                      `json:"map,omitempty"`
	KillCount       int                         `json:"kill_count"`
	PrimaryWeapon   string                      `json:"primary_weapon,omitempty"`
	SmokeCount      int                         `json:"smoke_count,omitempty"`
	PrimarySmoke    string                      `json:"primary_smoke,omitempty"`
	Input           string                      `json:"input"`
	Output          string                      `json:"output"`
	SourceArtifact  recording.RecordingArtifact `json:"source_artifact,omitempty"`
	OutputArtifact  recording.RecordingArtifact `json:"output_artifact,omitempty"`
	PublishArtifact recording.RecordingArtifact `json:"publish_artifact,omitempty"`
	PromptPath      string                      `json:"prompt_path"`
	PublishPath     string                      `json:"publish_path"`
	MusicPath       string                      `json:"music_path,omitempty"`
	NarrationAudio  string                      `json:"narration_audio,omitempty"`
	NarrationSHA256 string                      `json:"narration_sha256,omitempty"`
	// MusicVolume is the gain applied to the mixed music track, in (0,1];
	// 0 means unset and keeps the default 1.0 balance.
	MusicVolume float64 `json:"music_volume,omitempty"`
	// GameVolume is the gain applied to captured game audio when music is
	// mixed, in [0,1]. Nil keeps the historical 0.20 duck.
	GameVolume *float64 `json:"game_volume,omitempty"`
	// VoiceVolume is the gain applied to each POV-team comms track, in [0,1].
	// Nil keeps the historical 0.85 gain.
	VoiceVolume       *float64   `json:"voice_volume,omitempty"`
	VoiceTracks       []string   `json:"voice_tracks,omitempty"`
	VoiceTickrate     int        `json:"voice_tickrate,omitempty"`
	Tickrate          int        `json:"tickrate,omitempty"`
	CommsPart         *ShortPart `json:"comms_part,omitempty"`
	RhythmPath        string     `json:"rhythm_path,omitempty"`
	OutputFormat      string     `json:"output_format,omitempty"`
	KillEffect        string     `json:"kill_effect,omitempty"`
	Transition        string     `json:"transition,omitempty"`
	Intro             bool       `json:"intro,omitempty"`
	Outro             bool       `json:"outro,omitempty"`
	IntroText         string     `json:"intro_text,omitempty"`
	OutroText         string     `json:"outro_text,omitempty"`
	HookText          bool       `json:"hook_text,omitempty"`
	HookMode          string     `json:"hook_mode,omitempty"`
	KillCounter       bool       `json:"kill_counter,omitempty"`
	KillfeedOverlay   bool       `json:"killfeed_overlay,omitempty"`
	CenteredKillfeed  bool       `json:"centered_killfeed,omitempty"`
	TailTrimSeconds   float64    `json:"tail_trim_seconds,omitempty"`
	OutputFPS         int        `json:"output_fps,omitempty"`
	SourceWidth       int        `json:"source_width,omitempty"`
	SourceHeight      int        `json:"source_height,omitempty"`
	SourceFPS         int        `json:"source_fps,omitempty"`
	VideoCRF          int        `json:"video_crf,omitempty"`
	VideoPreset       string     `json:"video_preset,omitempty"`
	VideoEncoder      string     `json:"video_encoder,omitempty"`
	Threads           int        `json:"threads,omitempty"`
	HQFilters         bool       `json:"hq_filters,omitempty"`
	AudioNormalize    bool       `json:"audio_normalize,omitempty"`
	TemporalSmoothing bool       `json:"temporal_smoothing,omitempty"`
	// KillfeedASS and KillfeedFontsDir are the generated centered killfeed
	// script and the HUD faces libass loads for it.
	KillfeedASS      string `json:"killfeed_ass,omitempty"`
	KillfeedFontsDir string `json:"killfeed_fonts_dir,omitempty"`
	// VerticalHUDASS and VerticalHUDFontsDir are the generated 9:16 HUD script and its faces.
	VerticalHUDASS      string `json:"vertical_hud_ass,omitempty"`
	VerticalHUDFontsDir string `json:"vertical_hud_fonts_dir,omitempty"`
	// RadarASS and RadarFontsDir are the radar's moving layer, drawn over its plate images.
	RadarASS      string `json:"radar_ass,omitempty"`
	RadarFontsDir string `json:"radar_fonts_dir,omitempty"`
	// SubtitlesASS and SubtitlesFontsDir are the team comms subtitles and their faces.
	SubtitlesASS      string `json:"subtitles_ass,omitempty"`
	SubtitlesFontsDir string `json:"subtitles_fonts_dir,omitempty"`
	NarrationASS      string `json:"narration_ass,omitempty"`
	NarrationFontsDir string `json:"narration_fonts_dir,omitempty"`
	// KeyDropFamily / KeyDropStyle / KeyDropCode / KeyDropPositionY / KeyDropImagePath paint
	// the optional sponsor plate for a bounded window of the short.
	KeyDropFamily          string      `json:"keydrop_family,omitempty"`
	KeyDropStyle           string      `json:"keydrop_style,omitempty"`
	KeyDropCode            string      `json:"keydrop_code,omitempty"`
	KeyDropPositionY       *float64    `json:"keydrop_position_y,omitempty"`
	KeyDropStartSeconds    *float64    `json:"keydrop_start_seconds,omitempty"`
	KeyDropEndSeconds      *float64    `json:"keydrop_end_seconds,omitempty"`
	KeyDropImagePath       string      `json:"keydrop_image_path,omitempty"`
	FullDemoIntroImagePath string      `json:"full_demo_intro_image_path,omitempty"`
	FullDemoOutroImagePath string      `json:"full_demo_outro_image_path,omitempty"`
	CaptionPath            string      `json:"caption_path"`
	CoverPath              string      `json:"cover_path,omitempty"`
	CoverSheetPath         string      `json:"cover_sheet_path,omitempty"`
	CoverTimeSeconds       float64     `json:"cover_time_seconds"`
	CoverFirstFrame        bool        `json:"cover_first_frame,omitempty"`
	DurationSeconds        float64     `json:"duration_seconds,omitempty"`
	Label                  string      `json:"label"`
	Title                  string      `json:"title"`
	Headline               string      `json:"headline"`
	Caption                string      `json:"caption"`
	Hashtags               []string    `json:"hashtags,omitempty"`
	Kills                  []KillCue   `json:"kills,omitempty"`
	Smokes                 []SmokeCue  `json:"smokes,omitempty"`
	Parts                  []ShortPart `json:"parts,omitempty"`
	Effects                []Effect    `json:"effects,omitempty"`
	FFmpegCommand          []string    `json:"ffmpeg_command"`
	CoverCommand           []string    `json:"cover_command,omitempty"`
	CoverSheetCommand      []string    `json:"cover_sheet_command,omitempty"`
	QualityCommand         []string    `json:"quality_command,omitempty"`
	RenderLogPath          string      `json:"render_log_path,omitempty"`
	QualityLogPath         string      `json:"quality_log_path,omitempty"`

	// Overlays are the optional play badges and closing stats card.
	Overlays ShortOverlays `json:"overlays,omitzero"`
}

type ShortPart struct {
	SegmentID            string                      `json:"segment_id"`
	Input                string                      `json:"input"`
	SourceArtifact       recording.RecordingArtifact `json:"source_artifact,omitempty"`
	DurationSeconds      float64                     `json:"duration_seconds,omitempty"`
	TimelineStartSeconds float64                     `json:"timeline_start_seconds,omitempty"`
	GapBeforeSeconds     float64                     `json:"gap_before_seconds,omitempty"`
	TickStart            int                         `json:"tick_start,omitempty"`
	TickEnd              int                         `json:"tick_end,omitempty"`
	CaptureTickStart     int                         `json:"capture_tick_start,omitempty"`
	CaptureTickEnd       int                         `json:"capture_tick_end,omitempty"`
	Kills                []KillCue                   `json:"kills,omitempty"`
	// Player names the part's POV in a multi-POV Short; empty otherwise.
	Player string `json:"player,omitempty"`
	// Speed below 1 plays the part in slow motion (the victim replay).
	Speed              float64 `json:"speed,omitempty"`
	HoldAfterSeconds   float64 `json:"hold_after_seconds,omitempty"`
	SourceStartSeconds float64 `json:"source_start_seconds,omitempty"`
	IsHook             bool    `json:"is_hook,omitempty"`
}

type KillCue struct {
	Tick         int     `json:"tick"`
	TimeSeconds  float64 `json:"time_seconds"`
	Weapon       string  `json:"weapon,omitempty"`
	Attacker     string  `json:"attacker,omitempty"`
	AttackerSide string  `json:"attacker_side,omitempty"`
	Victim       string  `json:"victim,omitempty"`
	VictimSide   string  `json:"victim_side,omitempty"`
	Headshot     bool    `json:"headshot,omitempty"`
	Wallbang     bool    `json:"wallbang,omitempty"`
	// ClutchVs and ClutchResult copy the kill plan's clutch for the play badge.
	ClutchVs     int    `json:"clutch_vs,omitempty"`
	ClutchResult string `json:"clutch_result,omitempty"`
}

type SmokeCue struct {
	ID              string     `json:"id,omitempty"`
	Type            string     `json:"type,omitempty"`
	Round           int        `json:"round,omitempty"`
	ThrowTick       int        `json:"throw_tick,omitempty"`
	PopTick         int        `json:"pop_tick,omitempty"`
	ExpireTick      int        `json:"expire_tick,omitempty"`
	TimeSeconds     float64    `json:"time_seconds"`
	PopTimeSeconds  float64    `json:"pop_time_seconds,omitempty"`
	ThrowPlace      string     `json:"throw_place,omitempty"`
	ThrowAction     string     `json:"throw_action,omitempty"`
	ThrowClick      string     `json:"throw_click,omitempty"`
	ViewYaw         float64    `json:"view_yaw,omitempty"`
	ViewPitch       float64    `json:"view_pitch,omitempty"`
	ThrowEyePos     [3]float64 `json:"throw_eye_pos,omitempty"`
	Stance          string     `json:"stance,omitempty"`
	Movement        string     `json:"movement,omitempty"`
	Speed2D         float64    `json:"speed_2d,omitempty"`
	OnGround        bool       `json:"on_ground,omitempty"`
	Walking         bool       `json:"walking,omitempty"`
	Ducking         bool       `json:"ducking,omitempty"`
	Destination     string     `json:"destination,omitempty"`
	FromArea        string     `json:"from_area,omitempty"`
	Side            string     `json:"side,omitempty"`
	MatchID         string     `json:"match_id,omitempty"`
	Confidence      float64    `json:"confidence,omitempty"`
	DistanceUnits   float64    `json:"distance_units,omitempty"`
	ThrowPos        [3]float64 `json:"throw_pos,omitempty"`
	LandingPos      [3]float64 `json:"landing_pos,omitempty"`
	Matched         bool       `json:"matched,omitempty"`
	UnmatchedReason string     `json:"unmatched_reason,omitempty"`
}

type Result struct {
	Preset            string        `json:"preset"`
	InputFingerprint  string        `json:"input_fingerprint,omitempty"`
	RecordingResult   string        `json:"recording_result"`
	KillPlan          string        `json:"killplan,omitempty"`
	OutputDir         string        `json:"output_dir"`
	PublishDir        string        `json:"publish_dir"`
	GalleryPath       string        `json:"gallery_path"`
	SummaryPath       string        `json:"summary_path"`
	SegmentFilter     []string      `json:"segment_filter,omitempty"`
	Limit             int           `json:"limit,omitempty"`
	RankMoments       bool          `json:"rank_moments,omitempty"`
	SkipExisting      bool          `json:"skip_existing,omitempty"`
	EffectsPath       string        `json:"effects_path,omitempty"`
	EffectsPreset     string        `json:"effects_preset,omitempty"`
	MusicPath         string        `json:"music_path,omitempty"`
	RhythmPath        string        `json:"rhythm_path,omitempty"`
	OutputFormat      string        `json:"output_format,omitempty"`
	KillEffect        string        `json:"kill_effect,omitempty"`
	Transition        string        `json:"transition,omitempty"`
	Intro             bool          `json:"intro,omitempty"`
	Outro             bool          `json:"outro,omitempty"`
	IntroText         string        `json:"intro_text,omitempty"`
	OutroText         string        `json:"outro_text,omitempty"`
	HookText          bool          `json:"hook_text,omitempty"`
	HookMode          string        `json:"hook_mode,omitempty"`
	HookVariants      []string      `json:"hook_variants,omitempty"`
	KillCounter       bool          `json:"kill_counter,omitempty"`
	KillfeedOverlay   bool          `json:"killfeed_overlay,omitempty"`
	TailTrimSeconds   float64       `json:"tail_trim_seconds,omitempty"`
	OutputFPS         int           `json:"output_fps,omitempty"`
	CompileSegments   bool          `json:"compile_segments,omitempty"`
	LineupCatalogPath string        `json:"lineup_catalog_path,omitempty"`
	UnmatchedSmokes   string        `json:"unmatched_smokes,omitempty"`
	VideoCRF          int           `json:"video_crf,omitempty"`
	VideoPreset       string        `json:"video_preset,omitempty"`
	HQFilters         bool          `json:"hq_filters,omitempty"`
	AudioNormalize    bool          `json:"audio_normalize,omitempty"`
	QualityChecks     bool          `json:"quality_checks,omitempty"`
	CoverSheets       bool          `json:"cover_sheets,omitempty"`
	CoverFirstFrame   bool          `json:"cover_first_frame,omitempty"`
	TemporalSmoothing bool          `json:"temporal_smoothing,omitempty"`
	CoversEnabled     bool          `json:"covers_enabled"`
	DryRun            bool          `json:"dry_run,omitempty"`
	Executed          bool          `json:"executed"`
	Shorts            []ShortResult `json:"shorts"`
	Warnings          []string      `json:"warnings,omitempty"`
	Error             string        `json:"error,omitempty"`
}

// RenderPerformance records local, content-free measurements for one finished
// short. It deliberately stores no machine identity or media path, so results
// can be compared across real jobs without expanding telemetry exposure.
type RenderPerformance struct {
	KillfeedProbeMS int64 `json:"killfeed_probe_ms,omitempty"`
	RenderMS        int64 `json:"render_ms,omitempty"`
	ProbeMS         int64 `json:"probe_ms,omitempty"`
	// QualityCheckMS is the elapsed process time that executed quality checks.
	// For plain shorts that is the separate quality-check pass. For Full Demo it
	// is now the combined mandatory delivery decode plus the optional
	// black/freeze filters in the same process (including the optional-setup
	// retry), so it overlaps RenderMS, is not separately additive to it, and is
	// not directly comparable to the former separate-pass duration. The shared
	// process interval is also visible in FullDemoTiming's "delivery" stage; no
	// optional incremental cost is measured or claimed.
	QualityCheckMS              int64   `json:"quality_check_ms,omitempty"`
	CoverMS                     int64   `json:"cover_ms,omitempty"`
	CoverSheetMS                int64   `json:"cover_sheet_ms,omitempty"`
	OutputBytes                 int64   `json:"output_bytes,omitempty"`
	MediaDurationSeconds        float64 `json:"media_duration_seconds,omitempty"`
	RenderSecondsPerMediaSecond float64 `json:"render_seconds_per_media_second,omitempty"`
	Reused                      bool    `json:"reused,omitempty"`
	// FullDemoTiming is present only for Full Demo renders. It records the
	// existing FFmpeg diagnostic intervals with stage/index/attempt annotations;
	// non-FullDemo renders leave it nil and unchanged.
	FullDemoTiming *FullDemoTimingMetrics `json:"full_demo_timing,omitempty"`
	// ShortPackTiming records the shorts-pack stage intervals of this short
	// (encode, probe, publish, quality check, covers) plus how long it held a
	// bounded render job slot. It is additive evidence over the counters above:
	// the spans measure the same intervals, so they must never be added to
	// RenderMS. It is absent when the pack render never reached this short.
	ShortPackTiming *ShortPackTimingMetrics `json:"short_pack_timing,omitempty"`
}

type ShortResult struct {
	FullDemo           *FullDemoRenderEvidence     `json:"full_demo,omitempty"`
	Index              int                         `json:"index"`
	SegmentID          string                      `json:"segment_id"`
	Preset             string                      `json:"preset,omitempty"`
	Input              string                      `json:"input"`
	Output             string                      `json:"output"`
	SourceArtifact     recording.RecordingArtifact `json:"source_artifact,omitempty"`
	PromptPath         string                      `json:"prompt_path"`
	PublishPath        string                      `json:"publish_path"`
	MusicPath          string                      `json:"music_path,omitempty"`
	MusicFilter        string                      `json:"music_filter,omitempty"`
	NarrationSHA256    string                      `json:"narration_sha256,omitempty"`
	RhythmPath         string                      `json:"rhythm_path,omitempty"`
	OutputFormat       string                      `json:"output_format,omitempty"`
	KillEffect         string                      `json:"kill_effect,omitempty"`
	Transition         string                      `json:"transition,omitempty"`
	Intro              bool                        `json:"intro,omitempty"`
	Outro              bool                        `json:"outro,omitempty"`
	IntroText          string                      `json:"intro_text,omitempty"`
	OutroText          string                      `json:"outro_text,omitempty"`
	HookText           bool                        `json:"hook_text,omitempty"`
	HookMode           string                      `json:"hook_mode,omitempty"`
	KillCounter        bool                        `json:"kill_counter,omitempty"`
	KillfeedOverlay    bool                        `json:"killfeed_overlay,omitempty"`
	TailTrimSeconds    float64                     `json:"tail_trim_seconds,omitempty"`
	OutputFPS          int                         `json:"output_fps,omitempty"`
	VideoCRF           int                         `json:"video_crf,omitempty"`
	VideoPreset        string                      `json:"video_preset,omitempty"`
	Threads            int                         `json:"threads,omitempty"`
	HQFilters          bool                        `json:"hq_filters,omitempty"`
	AudioNormalize     bool                        `json:"audio_normalize,omitempty"`
	TemporalSmoothing  bool                        `json:"temporal_smoothing,omitempty"`
	CaptionPath        string                      `json:"caption_path"`
	CoverPath          string                      `json:"cover_path,omitempty"`
	CoverSheetPath     string                      `json:"cover_sheet_path,omitempty"`
	CoverTimeSeconds   float64                     `json:"cover_time_seconds"`
	CoverFirstFrame    bool                        `json:"cover_first_frame,omitempty"`
	DurationSeconds    float64                     `json:"duration_seconds,omitempty"`
	Title              string                      `json:"title"`
	Headline           string                      `json:"headline"`
	Caption            string                      `json:"caption"`
	Hashtags           []string                    `json:"hashtags,omitempty"`
	SmokeCount         int                         `json:"smoke_count,omitempty"`
	PrimarySmoke       string                      `json:"primary_smoke,omitempty"`
	Smokes             []SmokeCue                  `json:"smokes,omitempty"`
	Parts              []ShortPart                 `json:"parts,omitempty"`
	Effects            []Effect                    `json:"effects,omitempty"`
	OutputArtifact     recording.RecordingArtifact `json:"output_artifact,omitempty"`
	PublishArtifact    recording.RecordingArtifact `json:"publish_artifact,omitempty"`
	CoverArtifact      recording.RecordingArtifact `json:"cover_artifact,omitempty"`
	CoverSheetArtifact recording.RecordingArtifact `json:"cover_sheet_artifact,omitempty"`
	RenderSkipped      bool                        `json:"render_skipped,omitempty"`
	CoverSkipped       bool                        `json:"cover_skipped,omitempty"`
	CoverSheetSkipped  bool                        `json:"cover_sheet_skipped,omitempty"`
	FFmpegCommand      []string                    `json:"ffmpeg_command"`
	CoverCommand       []string                    `json:"cover_command,omitempty"`
	CoverSheetCommand  []string                    `json:"cover_sheet_command,omitempty"`
	QualityCommand     []string                    `json:"quality_command,omitempty"`
	RenderLogPath      string                      `json:"render_log_path,omitempty"`
	QualityLogPath     string                      `json:"quality_log_path,omitempty"`
	Performance        *RenderPerformance          `json:"performance,omitempty"`
	DemoFacts          *DemoFacts                  `json:"demo_facts,omitempty"`
}

type PackManifest struct {
	Preset            string        `json:"preset"`
	RecordingResult   string        `json:"recording_result"`
	KillPlan          string        `json:"killplan,omitempty"`
	PublishDir        string        `json:"publish_dir"`
	GalleryPath       string        `json:"gallery_path"`
	SummaryPath       string        `json:"summary_path"`
	SegmentFilter     []string      `json:"segment_filter,omitempty"`
	Limit             int           `json:"limit,omitempty"`
	RankMoments       bool          `json:"rank_moments,omitempty"`
	SkipExisting      bool          `json:"skip_existing,omitempty"`
	EffectsPath       string        `json:"effects_path,omitempty"`
	EffectsPreset     string        `json:"effects_preset,omitempty"`
	MusicPath         string        `json:"music_path,omitempty"`
	RhythmPath        string        `json:"rhythm_path,omitempty"`
	OutputFormat      string        `json:"output_format,omitempty"`
	KillEffect        string        `json:"kill_effect,omitempty"`
	Transition        string        `json:"transition,omitempty"`
	Intro             bool          `json:"intro,omitempty"`
	Outro             bool          `json:"outro,omitempty"`
	OutputFPS         int           `json:"output_fps,omitempty"`
	CompileSegments   bool          `json:"compile_segments,omitempty"`
	LineupCatalogPath string        `json:"lineup_catalog_path,omitempty"`
	UnmatchedSmokes   string        `json:"unmatched_smokes,omitempty"`
	VideoCRF          int           `json:"video_crf,omitempty"`
	VideoPreset       string        `json:"video_preset,omitempty"`
	HQFilters         bool          `json:"hq_filters,omitempty"`
	AudioNormalize    bool          `json:"audio_normalize,omitempty"`
	QualityChecks     bool          `json:"quality_checks,omitempty"`
	CoverSheets       bool          `json:"cover_sheets,omitempty"`
	CoverFirstFrame   bool          `json:"cover_first_frame,omitempty"`
	TemporalSmoothing bool          `json:"temporal_smoothing,omitempty"`
	CoversEnabled     bool          `json:"covers_enabled"`
	Items             []PublishItem `json:"items"`
	Warnings          []string      `json:"warnings,omitempty"`
}

type PublishItem struct {
	FullDemo           *FullDemoRenderEvidence     `json:"full_demo,omitempty"`
	Index              int                         `json:"index"`
	SegmentID          string                      `json:"segment_id"`
	Preset             string                      `json:"preset,omitempty"`
	Player             string                      `json:"player"`
	Map                string                      `json:"map,omitempty"`
	KillCount          int                         `json:"kill_count"`
	PrimaryWeapon      string                      `json:"primary_weapon,omitempty"`
	SmokeCount         int                         `json:"smoke_count,omitempty"`
	PrimarySmoke       string                      `json:"primary_smoke,omitempty"`
	Source             string                      `json:"source"`
	Video              string                      `json:"video"`
	SourceArtifact     recording.RecordingArtifact `json:"source_artifact,omitempty"`
	MusicPath          string                      `json:"music_path,omitempty"`
	RhythmPath         string                      `json:"rhythm_path,omitempty"`
	OutputFormat       string                      `json:"output_format,omitempty"`
	KillEffect         string                      `json:"kill_effect,omitempty"`
	Transition         string                      `json:"transition,omitempty"`
	Intro              bool                        `json:"intro,omitempty"`
	Outro              bool                        `json:"outro,omitempty"`
	HookMode           string                      `json:"hook_mode,omitempty"`
	OutputFPS          int                         `json:"output_fps,omitempty"`
	VideoCRF           int                         `json:"video_crf,omitempty"`
	VideoPreset        string                      `json:"video_preset,omitempty"`
	HQFilters          bool                        `json:"hq_filters,omitempty"`
	AudioNormalize     bool                        `json:"audio_normalize,omitempty"`
	TemporalSmoothing  bool                        `json:"temporal_smoothing,omitempty"`
	CaptionPath        string                      `json:"caption_path"`
	CoverPath          string                      `json:"cover_path,omitempty"`
	CoverSheetPath     string                      `json:"cover_sheet_path,omitempty"`
	CoverTimeSeconds   float64                     `json:"cover_time_seconds"`
	CoverFirstFrame    bool                        `json:"cover_first_frame,omitempty"`
	Title              string                      `json:"title"`
	Headline           string                      `json:"headline"`
	Caption            string                      `json:"caption"`
	Hashtags           []string                    `json:"hashtags,omitempty"`
	Effects            []Effect                    `json:"effects,omitempty"`
	Smokes             []SmokeCue                  `json:"smokes,omitempty"`
	Parts              []ShortPart                 `json:"parts,omitempty"`
	DurationSeconds    float64                     `json:"duration_seconds,omitempty"`
	Artifact           recording.RecordingArtifact `json:"artifact,omitempty"`
	CoverArtifact      recording.RecordingArtifact `json:"cover_artifact,omitempty"`
	CoverSheetArtifact recording.RecordingArtifact `json:"cover_sheet_artifact,omitempty"`
}

type EffectType string

const (
	EffectZoom     EffectType = "zoom"
	EffectFlash    EffectType = "flash"
	EffectText     EffectType = "text"
	EffectGrade    EffectType = "grade"
	EffectImage    EffectType = "image"
	EffectKillfeed EffectType = "killfeed"
	EffectShake    EffectType = "shake"
	EffectChroma   EffectType = "chroma"
	EffectGlitch   EffectType = "glitch"
)

type Effect struct {
	Type               EffectType   `json:"type"`
	StartSeconds       float64      `json:"start_seconds"`
	EndSeconds         float64      `json:"end_seconds"`
	AtSeconds          float64      `json:"at_seconds,omitempty"`
	Scale              float64      `json:"scale,omitempty"`
	Opacity            float64      `json:"opacity,omitempty"`
	Color              string       `json:"color,omitempty"`
	Value              string       `json:"value,omitempty"`
	Path               string       `json:"path,omitempty"`
	X                  string       `json:"x,omitempty"`
	Y                  string       `json:"y,omitempty"`
	Width              int          `json:"width,omitempty"`
	Height             int          `json:"height,omitempty"`
	CropX              int          `json:"crop_x,omitempty"`
	CropY              int          `json:"crop_y,omitempty"`
	CropWidth          int          `json:"crop_width,omitempty"`
	CropHeight         int          `json:"crop_height,omitempty"`
	Size               int          `json:"size,omitempty"`
	FontFile           string       `json:"fontfile,omitempty"`
	FontColor          string       `json:"font_color,omitempty"`
	BoxColor           string       `json:"box_color,omitempty"`
	BoxBorder          int          `json:"box_border,omitempty"`
	ShadowColor        string       `json:"shadow_color,omitempty"`
	ShadowX            int          `json:"shadow_x,omitempty"`
	ShadowY            int          `json:"shadow_y,omitempty"`
	Bold               bool         `json:"bold,omitempty"`
	BorderWidth        int          `json:"border_width,omitempty"`
	BorderColor        string       `json:"border_color,omitempty"`
	FadeInSeconds      float64      `json:"fade_in_seconds,omitempty"`
	FadeOutSeconds     float64      `json:"fade_out_seconds,omitempty"`
	Contrast           float64      `json:"contrast,omitempty"`
	Saturation         float64      `json:"saturation,omitempty"`
	Gamma              float64      `json:"gamma,omitempty"`
	Amplitude          float64      `json:"amplitude,omitempty"`
	Frequency          float64      `json:"frequency,omitempty"`
	Source             string       `json:"source,omitempty"`
	SourceIndex        int          `json:"source_index,omitempty"`
	SourceSegmentID    string       `json:"source_segment_id,omitempty"`
	SourceKillTick     int          `json:"source_kill_tick,omitempty"`
	SourceKillWeapon   string       `json:"source_kill_weapon,omitempty"`
	SourceKillVictim   string       `json:"source_kill_victim,omitempty"`
	SourceKillHeadshot bool         `json:"source_kill_headshot,omitempty"`
	SourceSmokeID      string       `json:"source_smoke_id,omitempty"`
	SourceSmokeType    string       `json:"source_smoke_type,omitempty"`
	SourceSmokeTarget  string       `json:"source_smoke_target,omitempty"`
	Sprite             *ImageSprite `json:"sprite,omitempty"`
}
