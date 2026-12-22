package editor

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/demooverlay"
	"github.com/rechedev9/cliphub/internal/moments"
	"github.com/rechedev9/cliphub/internal/overlaylang"
	"github.com/rechedev9/cliphub/internal/pathguard"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/rhythm"
	"github.com/rechedev9/cliphub/internal/subtitles"
)

// runInputs is everything Run resolves before it writes or renders anything:
// the manifest built from the recording, the optional Full Demo execution and
// the resolved tool paths. The render lab reuses it so it inspects exactly the
// manifest a render would produce.
type runInputs struct {
	manifest          Manifest
	recordingResult   recording.RecordingResult
	fullDemoExecution *FullDemoExecution
	outDir            string
	publishDir        string
	ffmpegPath        string
	commandFFmpeg     string
	ffprobePath       string
	coversEnabled     bool
}

func Run(ctx context.Context, cfg Config) (Result, error) {
	in, err := prepareRunInputs(ctx, cfg)
	if err != nil {
		return Result{}, err
	}
	manifest, outDir, publishDir := in.manifest, in.outDir, in.publishDir
	ffmpegPath, ffprobePath, coversEnabled := in.ffmpegPath, in.ffprobePath, in.coversEnabled
	if err := attachFullDemoExecution(&manifest, in.recordingResult, in.fullDemoExecution, in.commandFFmpeg); err != nil {
		return failResult(filepath.Join(outDir, "shorts-result.json"), resultFromManifest(manifest, cfg.DryRun), err)
	}
	result := resultFromManifest(manifest, cfg.DryRun)

	resultPath := filepath.Join(outDir, "shorts-result.json")
	if err := os.MkdirAll(filepath.Join(outDir, "prompts"), 0o750); err != nil {
		return failResult(resultPath, result, err)
	}
	result.Warnings = append(result.Warnings, writePrompts(manifest)...)
	result.Warnings = append(result.Warnings, writeCaptions(manifest)...)
	if err := WritePublishSummary(manifest.SummaryPath, manifest); err != nil {
		return failResult(resultPath, result, err)
	}
	if err := WriteManifest(filepath.Join(outDir, "edit-manifest.json"), manifest); err != nil {
		return failResult(resultPath, result, err)
	}
	if err := WriteUnmatchedSmokes(manifest); err != nil {
		return failResult(resultPath, result, err)
	}

	packPath := filepath.Join(publishDir, "pack-manifest.json")
	if cfg.DryRun {
		if err := writeFullDemoDocuments(outDir, manifest.Shorts); err != nil {
			return failResult(resultPath, result, err)
		}
		if err := WritePackManifest(packPath, PackManifestFromManifest(manifest, result)); err != nil {
			return failResult(resultPath, result, err)
		}
		if err := WritePublishGallery(manifest.GalleryPath, manifest); err != nil {
			return failResult(resultPath, result, err)
		}
		return result, WriteResult(resultPath, result)
	}
	if ffmpegPath == "" && mediaWorkRequired(manifest, coversEnabled, cfg.SkipExisting) {
		return failResult(resultPath, result, errors.New("ffmpeg not found"))
	}
	if err := renderShortPack(ctx, &manifest, &result, shortPackOptions{
		OutputDir:      outDir,
		ResultPath:     resultPath,
		PackPath:       packPath,
		FFprobePath:    ffprobePath,
		CoversEnabled:  coversEnabled,
		SkipExisting:   cfg.SkipExisting,
		ValidateVideos: true,
		RenderJobs:     cfg.RenderJobs,
		Progress:       NewProgressTracker(cfg.ProgressOutPath),
	}); err != nil {
		return result, err
	}
	return result, nil
}

func prepareRunInputs(ctx context.Context, cfg Config) (runInputs, error) {
	if err := cfg.validate(); err != nil {
		return runInputs{}, err
	}
	cfg.TailTrimSeconds = rhythm.NormalizeTailTrimSeconds(cfg.TailTrimSeconds)

	recordingResultPath, err := filepath.Abs(cfg.RecordingResultPath)
	if err != nil {
		return runInputs{}, fmt.Errorf("resolve recording result path: %w", err)
	}
	outDir, err := filepath.Abs(cfg.OutputDir)
	if err != nil {
		return runInputs{}, fmt.Errorf("resolve output path: %w", err)
	}

	recordingResult, err := ReadRecordingResult(recordingResultPath)
	if err != nil {
		return runInputs{}, err
	}
	recordingResult.Plan.Segments = recordingResult.Plan.SegmentsInEditorialOrder()
	if cfg.RankMoments {
		recordingResult.Plan.Segments = rankRecordingSegments(recordingResult.Plan)
		recordingResult.Plan.EditorialSegmentIDs = make(
			[]string,
			len(recordingResult.Plan.Segments),
		)
		for i, segment := range recordingResult.Plan.Segments {
			recordingResult.Plan.EditorialSegmentIDs[i] = segment.ID
		}
	}
	killPlan, killPlanPath, metadataWarnings, err := resolveKillPlan(recordingResultPath, cfg.KillPlanPath)
	if err != nil {
		return runInputs{}, err
	}
	publishDir := cfg.PublishDir
	if publishDir == "" {
		publishDir = defaultPublishDir(outDir)
	} else {
		publishDir, err = filepath.Abs(publishDir)
		if err != nil {
			return runInputs{}, fmt.Errorf("resolve publish path: %w", err)
		}
	}
	preset := cfg.Preset
	if preset == "" {
		preset = DefaultPreset().Name
	}
	videoCRF, err := normalizeVideoCRFForPreset(preset, cfg.VideoCRF)
	if err != nil {
		return runInputs{}, err
	}
	videoPreset, err := normalizeVideoPresetForPreset(preset, cfg.VideoPreset)
	if err != nil {
		return runInputs{}, err
	}
	effectsPath := cfg.EffectsPath
	if effectsPath != "" {
		effectsPath, err = filepath.Abs(effectsPath)
		if err != nil {
			return runInputs{}, fmt.Errorf("resolve effects script path: %w", err)
		}
	}
	musicPath := cfg.MusicPath
	if musicPath != "" {
		musicPath, err = filepath.Abs(musicPath)
		if err != nil {
			return runInputs{}, fmt.Errorf("resolve music path: %w", err)
		}
		if _, err := os.Stat(musicPath); err != nil {
			return runInputs{}, fmt.Errorf("music not found: %w", err)
		}
	}
	rhythmPath := cfg.RhythmPath
	if rhythmPath != "" {
		rhythmPath, err = filepath.Abs(rhythmPath)
		if err != nil {
			return runInputs{}, fmt.Errorf("resolve rhythm path: %w", err)
		}
		if _, err := os.Stat(rhythmPath); err != nil {
			return runInputs{}, fmt.Errorf("rhythm json not found: %w", err)
		}
	}
	narrator, err := resolveNarration(cfg)
	if err != nil {
		return runInputs{}, err
	}
	sourceInputs := []pathguard.Input{{Flag: "recording result", Path: recordingResultPath}}
	for _, input := range []pathguard.Input{
		{Flag: "kill plan", Path: killPlanPath},
		{Flag: "effects script", Path: effectsPath},
		{Flag: "music", Path: musicPath},
		{Flag: "narration", Path: cfg.NarrationPath},
		{Flag: "narration audio", Path: narrator.Audio},
		{Flag: "rhythm", Path: rhythmPath},
		{Flag: "lineup catalog", Path: cfg.LineupCatalogPath},
	} {
		if input.Path != "" {
			sourceInputs = append(sourceInputs, input)
		}
	}
	recordingBaseDir := filepath.Dir(recordingResultPath)
	for _, artifact := range recordingResult.Artifacts {
		if artifact.Path != "" {
			sourceInputs = append(sourceInputs, pathguard.Input{
				Flag: "recording artifact",
				Path: resolvePath(recordingBaseDir, artifact.Path),
			})
		}
	}
	if err := pathguard.RejectInputsWithinDirectory(outDir, sourceInputs...); err != nil {
		return runInputs{}, err
	}
	if err := pathguard.RejectInputsWithinDirectory(publishDir, sourceInputs...); err != nil {
		return runInputs{}, err
	}

	ffmpegPath := cfg.FFmpegPath
	if ffmpegPath == "" {
		ffmpegPath = recording.FindFFmpeg()
	}
	commandFFmpeg := ffmpegPath
	if commandFFmpeg == "" {
		commandFFmpeg = "ffmpeg"
	}
	ffprobePath := cfg.FFprobePath
	if ffprobePath == "" {
		ffprobePath = recording.FindFFprobe()
	}
	coversEnabled := !cfg.DisableCovers
	fullDemoExecution, err := readFullDemoExecution(ctx, cfg.FullDemoExecutionPath, outDir, publishDir)
	if err != nil {
		return runInputs{}, err
	}
	if fullDemoExecution != nil {
		if err := verifyFullDemoCapturedInputs(ctx, recordingResult.Artifacts, recordingBaseDir, ffprobePath, cfg.DryRun); err != nil {
			return runInputs{}, err
		}
		if cfg.RankMoments || cfg.Limit != 0 || cfg.TailTrimSeconds != 0 || cfg.MusicPath != "" || cfg.VoiceDir != "" || cfg.RhythmPath != "" || cfg.EffectsPath != "" || cfg.Intro || cfg.Outro || cfg.HookText || cfg.HookMode != "" || len(cfg.HookVariants) > 0 || cfg.KillCounter || cfg.PlayBadges || cfg.WinProbability || cfg.PlayerLabels || cfg.GrenadeTrails || cfg.WorldTrackPath != "" || cfg.VerticalHUD || cfg.VerticalHUDTrackPath != "" || cfg.StatsCardPath != "" || cfg.PlayerCardsPath != "" || cfg.CoverFirstFrame || cfg.KeyDropStyle != "" || cfg.Watermark != nil || cfg.SponsorBanner != nil || cfg.SubscribeCard != nil || cfg.Radar || cfg.RadarTrackPath != "" || cfg.SubtitlesPath != "" || cfg.OverlayLanguage != overlaylang.Spanish {
			return runInputs{}, fmt.Errorf("full demo execution cannot be overridden by legacy editorial flags")
		}
		if coversEnabled != (fullDemoExecution.Approved.Document.Options.Outputs.CoverPolicy != "no-cover") {
			return runInputs{}, fmt.Errorf("full demo cover flag differs from approval")
		}
	}

	// Per-kill killfeed crop measurement extracts source frames with FFmpeg,
	// so dry runs keep the static crop defaults.
	var killfeedProbe killfeedWindowProbe
	if !cfg.DryRun {
		killfeedProbe = ffmpegFrameProbe(ctx, commandFFmpeg)
	}
	var fullDemoOverlay *demooverlay.Document
	if path := strings.TrimSpace(cfg.FullDemoOverlayPath); path != "" {
		doc, err := demooverlay.Load(path)
		if err != nil {
			return runInputs{}, err
		}
		fullDemoOverlay = &doc
	}
	overlays := ShortOverlays{PlayBadges: cfg.PlayBadges, Language: cfg.OverlayLanguage}
	if cfg.WinProbability {
		overlays.WinProbability = winProbCues(recordingResult.Plan)
	}
	var worldWarnings, hudWarnings, radarWarnings []string
	if overlays.World, worldWarnings, err = prepareWorldOverlay(worldOverlayInput{cfg: cfg, plan: recordingResult.Plan, outDir: outDir}); err != nil {
		return runInputs{}, err
	}
	if overlays.VerticalHUD, hudWarnings, err = prepareVerticalHUD(verticalHUDInput{cfg: cfg, plan: recordingResult.Plan}); err != nil {
		return runInputs{}, err
	}
	if overlays.Radar, radarWarnings, err = prepareRadarOverlay(radarOverlayInput{cfg: cfg, plan: recordingResult.Plan}); err != nil {
		return runInputs{}, err
	}
	if overlays.Watermark, overlays.Banner, err = prepareBrandOverlays(cfg.Watermark, cfg.SponsorBanner, outDir); err != nil {
		return runInputs{}, err
	}
	if overlays.Subscribe, err = prepareShortSubscribe(cfg.SubscribeCard, cfg.OutputFormat, outDir); err != nil {
		return runInputs{}, err
	}
	if path := strings.TrimSpace(cfg.StatsCardPath); path != "" {
		if overlays.StatsCard, err = LoadStatsCard(path); err != nil {
			return runInputs{}, err
		}
	}
	if path := strings.TrimSpace(cfg.SubtitlesPath); path != "" {
		if overlays.Subtitles, err = subtitles.Load(path); err != nil {
			return runInputs{}, err
		}
	}
	var cardWarnings []string
	if path := strings.TrimSpace(cfg.PlayerCardsPath); path != "" {
		// Cards never fail a Short: one the renderer cannot draw leaves the Short without its cards.
		cards, cardErr := preparePlayerCards(playerCardsInput{path: path, outDir: outDir, language: cfg.OverlayLanguage})
		if cardErr != nil {
			cardWarnings = []string{fmt.Sprintf("player cards left out: %v", cardErr)}
		}
		overlays.PlayerCards = cards
	}

	var track phonkTrack
	var cinemaProbe func([]ShortPart) []cinemaShot
	if !cfg.DryRun {
		if track, err = analyzePhonk(ctx, preset, musicPath, commandFFmpeg); err != nil {
			return runInputs{}, fmt.Errorf("analyze Phonk Edit music: %w", err)
		}
		cinemaProbe = func(parts []ShortPart) []cinemaShot { return probeCinema(ctx, commandFFmpeg, parts) }
	}
	manifest, err := buildManifest(recordingResult, ManifestOptions{
		phonk:               track,
		cinemaProbe:         cinemaProbe,
		RecordingResultPath: recordingResultPath,
		KillPlanPath:        killPlanPath,
		OutputDir:           outDir,
		PublishDir:          publishDir,
		Preset:              preset,
		EffectsPath:         effectsPath,
		EffectsPreset:       cfg.EffectsPreset,
		MusicPath:           musicPath,
		MusicVolume:         cfg.MusicVolume,
		GameVolume:          cfg.GameVolume,
		VoiceVolume:         cfg.VoiceVolume,
		VoiceDir:            cfg.VoiceDir,
		RhythmPath:          rhythmPath,
		OutputFormat:        cfg.OutputFormat,
		ImpactSound:         cfg.ImpactSound,
		KillEffect:          cfg.KillEffect,
		Transition:          cfg.Transition,
		Intro:               cfg.Intro,
		Outro:               cfg.Outro,
		IntroText:           cfg.IntroText,
		OutroText:           cfg.OutroText,
		HookText:            cfg.HookText,
		HookMode:            cfg.HookMode,
		HookVariants:        cfg.HookVariants,
		KillCounter:         cfg.KillCounter,
		KillfeedOverlay:     cfg.KillfeedOverlay,
		CenteredKillfeed:    cfg.CenteredKillfeed,
		KeyDropFamily:       cfg.KeyDropFamily,
		KeyDropStyle:        cfg.KeyDropStyle,
		KeyDropCode:         cfg.KeyDropCode,
		KeyDropPositionY:    cfg.KeyDropPositionY,
		KeyDropStartSeconds: cfg.KeyDropStartSeconds,
		KeyDropEndSeconds:   cfg.KeyDropEndSeconds,
		TailTrimSeconds:     cfg.TailTrimSeconds,
		OutputFPS:           cfg.OutputFPS,
		CompileSegments:     cfg.CompileSegments,
		VictimReplay:        cfg.VictimReplay,
		VictimReplaySpeed:   cfg.VictimReplaySpeed,
		Overlays:            overlays,
		LineupCatalogPath:   cfg.LineupCatalogPath,
		SegmentIDs:          cfg.SegmentIDs,
		Limit:               cfg.Limit,
		RankMoments:         cfg.RankMoments,
		VideoCRF:            videoCRF,
		VideoPreset:         videoPreset,
		VideoEncoder:        cfg.VideoEncoder,
		Threads:             cfg.Threads,
		HQFilters:           cfg.HQFilters,
		AudioNormalize:      cfg.AudioNormalize,
		QualityChecks:       cfg.QualityChecks,
		CoverSheets:         cfg.CoverSheets,
		CoverSheetsSet:      cfg.CoverSheetsSet,
		CoverFirstFrame:     cfg.CoverFirstFrame,
		TemporalSmoothing:   cfg.TemporalSmoothing,
		FFmpegPath:          commandFFmpeg,
		CoversEnabled:       coversEnabled,
		SkipExisting:        cfg.SkipExisting,
		KillPlan:            killPlan,
		KillfeedFrameProbe:  killfeedProbe,
		OverlayAssetsDir:    cfg.OverlayAssetsDir,
		FullDemoOverlay:     fullDemoOverlay,
	})
	if err != nil {
		return runInputs{}, err
	}
	if err := ctx.Err(); err != nil {
		return runInputs{}, err
	}
	if narrator.Audio != "" {
		if err := attachNarration(ctx, &manifest, narrator, cfg.DryRun, commandFFmpeg, ffprobePath); err != nil {
			return runInputs{}, err
		}
	}
	manifest.Warnings = append(append(append(append(append(metadataWarnings, worldWarnings...), hudWarnings...), radarWarnings...), cardWarnings...), manifest.Warnings...)
	return runInputs{
		manifest:          manifest,
		recordingResult:   recordingResult,
		fullDemoExecution: fullDemoExecution,
		outDir:            outDir,
		publishDir:        publishDir,
		ffmpegPath:        ffmpegPath,
		commandFFmpeg:     commandFFmpeg,
		ffprobePath:       ffprobePath,
		coversEnabled:     coversEnabled,
	}, nil
}

func defaultPublishDir(outDir string) string {
	return filepath.Join(outDir, "shortslistosparasubir")
}

// failResult records an error on the result, marks it as not executed (no real
// render completed), persists it, and returns it with the error. Keeping
// Executed false on every error path stops a partially-run render from
// reporting executed:true.
func failResult(path string, result Result, err error) (Result, error) {
	result.Error = err.Error()
	result.Executed = false
	_ = WriteResult(path, result)
	return result, err
}

func (c Config) validate() error {
	if c.NarrationAudio != "" && c.NarrationPath != "" {
		return fmt.Errorf("--narration and --narration-audio cannot be combined")
	}
	if c.FullDemoExecutionPath != "" && (c.NarrationAudio != "" || c.NarrationPath != "") {
		return fmt.Errorf("narration cannot override Full Demo")
	}
	if c.RecordingResultPath == "" {
		return fmt.Errorf("recording result path is required")
	}
	if c.OutputDir == "" {
		return fmt.Errorf("output dir is required")
	}
	if c.Limit < 0 {
		return fmt.Errorf("limit must be >= 0")
	}
	if c.RankMoments && len(c.SegmentIDs) > 0 {
		return fmt.Errorf("rank moments cannot be combined with explicit segment ids")
	}
	if c.RenderJobs < 0 {
		return fmt.Errorf("render jobs must be >= 0")
	}
	if c.Threads < 0 {
		return fmt.Errorf("threads must be >= 0")
	}
	if c.VictimReplaySpeed != 0 && !slices.Contains(victimReplaySpeeds, c.VictimReplaySpeed) {
		return fmt.Errorf("victim replay speed must be 0.25, 0.5 or 1")
	}
	preset := c.Preset
	if preset == "" {
		preset = DefaultPreset().Name
	}
	if _, ok := PresetByName(preset); !ok {
		return unknownPresetError(c.Preset)
	}
	if _, err := normalizeVideoCRFForPreset(preset, c.VideoCRF); err != nil {
		return err
	}
	if _, err := normalizeVideoPresetForPreset(preset, c.VideoPreset); err != nil {
		return err
	}
	if err := validateVideoEncoder(c.VideoEncoder); err != nil {
		return err
	}
	if _, err := normalizeOutputFPS(c.OutputFPS); err != nil {
		return err
	}
	if _, err := normalizeOutputFormat(c.OutputFormat); err != nil {
		return err
	}
	if _, err := normalizeKillEffect(c.KillEffect); err != nil {
		return err
	}
	if _, err := normalizeTransition(c.Transition); err != nil {
		return err
	}
	if c.TailTrimSeconds < 0 || c.TailTrimSeconds > 10 {
		return fmt.Errorf("tail trim seconds must be between 0 and 10")
	}
	if c.RhythmPath != "" && c.MusicPath == "" {
		return fmt.Errorf("rhythm path requires music path")
	}
	if c.RhythmPath != "" && !c.CompileSegments {
		return fmt.Errorf("rhythm path requires compile segments")
	}
	for _, id := range c.SegmentIDs {
		if strings.TrimSpace(id) == "" {
			return fmt.Errorf("segment ids must not be empty")
		}
	}
	if c.EffectsPath == "" && c.EffectsPreset != "" {
		switch c.EffectsPreset {
		case EffectsPresetViralUltraClean, EffectsPresetViralAggressive, EffectsPresetGameplayNative:
		default:
			return fmt.Errorf("unknown effects preset %q", c.EffectsPreset)
		}
	}
	if _, _, _, err := resolveHookSelection(c.HookMode, c.HookVariants, c.HookText); err != nil {
		return err
	}
	return nil
}

func ReadRecordingResult(path string) (recording.RecordingResult, error) {
	// #nosec G304 -- recording result path is an explicit local CLI/config input.
	b, err := os.ReadFile(path)
	if err != nil {
		return recording.RecordingResult{}, err
	}
	var result recording.RecordingResult
	if err := json.Unmarshal(b, &result); err != nil {
		return recording.RecordingResult{}, err
	}
	return result, nil
}

func WriteManifest(path string, manifest Manifest) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return err
	}
	b, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append(b, '\n'), 0o600)
}

func WriteResult(path string, result Result) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return err
	}
	b, err := json.MarshalIndent(result, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append(b, '\n'), 0o600)
}

func WritePackManifest(path string, manifest PackManifest) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return err
	}
	b, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, append(b, '\n'), 0o600)
}

func resultFromManifest(manifest Manifest, dryRun bool) Result {
	result := Result{
		Preset:            manifest.Preset,
		RecordingResult:   manifest.RecordingResult,
		KillPlan:          manifest.KillPlan,
		OutputDir:         manifest.OutputDir,
		PublishDir:        manifest.PublishDir,
		GalleryPath:       manifest.GalleryPath,
		SummaryPath:       manifest.SummaryPath,
		SegmentFilter:     append([]string(nil), manifest.SegmentFilter...),
		Limit:             manifest.Limit,
		RankMoments:       manifest.RankMoments,
		SkipExisting:      manifest.SkipExisting,
		EffectsPath:       manifest.EffectsPath,
		EffectsPreset:     manifest.EffectsPreset,
		MusicPath:         manifest.MusicPath,
		RhythmPath:        manifest.RhythmPath,
		OutputFormat:      manifest.OutputFormat,
		KillEffect:        manifest.KillEffect,
		Transition:        manifest.Transition,
		Intro:             manifest.Intro,
		Outro:             manifest.Outro,
		IntroText:         manifest.IntroText,
		OutroText:         manifest.OutroText,
		HookText:          manifest.HookText,
		HookMode:          manifest.HookMode,
		HookVariants:      append([]string(nil), manifest.HookVariants...),
		KillCounter:       manifest.KillCounter,
		KillfeedOverlay:   manifest.KillfeedOverlay,
		TailTrimSeconds:   manifest.TailTrimSeconds,
		OutputFPS:         manifest.OutputFPS,
		CompileSegments:   manifest.CompileSegments,
		LineupCatalogPath: manifest.LineupCatalogPath,
		UnmatchedSmokes:   manifest.UnmatchedSmokes,
		VideoCRF:          manifest.VideoCRF,
		VideoPreset:       manifest.VideoPreset,
		HQFilters:         manifest.HQFilters,
		AudioNormalize:    manifest.AudioNormalize,
		QualityChecks:     manifest.QualityChecks,
		CoverSheets:       manifest.CoverSheets,
		CoverFirstFrame:   manifest.CoverFirstFrame,
		TemporalSmoothing: manifest.TemporalSmoothing,
		CoversEnabled:     manifest.CoversEnabled,
		DryRun:            dryRun,
		Executed:          !dryRun,
		Warnings:          append([]string(nil), manifest.Warnings...),
		Shorts:            make([]ShortResult, 0, len(manifest.Shorts)),
	}
	for _, short := range manifest.Shorts {
		result.Shorts = append(result.Shorts, ShortResult{
			FullDemo:          short.FullDemo,
			DemoFacts:         manifest.demoFacts.forShort(short),
			Index:             short.Index,
			SegmentID:         short.SegmentID,
			Preset:            short.Preset,
			Input:             short.Input,
			Output:            short.Output,
			SourceArtifact:    short.SourceArtifact,
			PromptPath:        short.PromptPath,
			PublishPath:       short.PublishPath,
			MusicPath:         short.MusicPath,
			MusicFilter:       strings.TrimSuffix(phonkMusicFilter(short), ","),
			NarrationSHA256:   short.NarrationSHA256,
			RhythmPath:        short.RhythmPath,
			OutputFormat:      short.OutputFormat,
			KillEffect:        short.KillEffect,
			Transition:        short.Transition,
			Intro:             short.Intro,
			Outro:             short.Outro,
			IntroText:         short.IntroText,
			OutroText:         short.OutroText,
			HookText:          short.HookText,
			HookMode:          short.HookMode,
			KillCounter:       short.KillCounter,
			KillfeedOverlay:   short.KillfeedOverlay,
			TailTrimSeconds:   short.TailTrimSeconds,
			OutputFPS:         short.OutputFPS,
			VideoCRF:          short.VideoCRF,
			VideoPreset:       short.VideoPreset,
			Threads:           short.Threads,
			HQFilters:         short.HQFilters,
			AudioNormalize:    short.AudioNormalize,
			TemporalSmoothing: short.TemporalSmoothing,
			CaptionPath:       short.CaptionPath,
			CoverPath:         short.CoverPath,
			CoverSheetPath:    short.CoverSheetPath,
			CoverTimeSeconds:  short.CoverTimeSeconds,
			CoverFirstFrame:   short.CoverFirstFrame,
			DurationSeconds:   short.DurationSeconds,
			Title:             short.Title,
			Headline:          short.Headline,
			Caption:           short.Caption,
			Hashtags:          append([]string(nil), short.Hashtags...),
			SmokeCount:        short.SmokeCount,
			PrimarySmoke:      short.PrimarySmoke,
			Smokes:            append([]SmokeCue(nil), short.Smokes...),
			Parts:             append([]ShortPart(nil), short.Parts...),
			Effects:           append([]Effect(nil), short.Effects...),
			FFmpegCommand:     append([]string(nil), short.FFmpegCommand...),
			CoverCommand:      append([]string(nil), short.CoverCommand...),
			CoverSheetCommand: append([]string(nil), short.CoverSheetCommand...),
			QualityCommand:    append([]string(nil), short.QualityCommand...),
			RenderLogPath:     short.RenderLogPath,
			QualityLogPath:    short.QualityLogPath,
		})
	}
	return result
}

func rankRecordingSegments(plan recording.RecordingPlan) []recording.RecordingSegment {
	byID := make(map[string]recording.RecordingSegment, len(plan.Segments))
	for _, segment := range plan.Segments {
		byID[segment.ID] = segment
	}
	ranked := moments.Rank(plan.ToKillPlan())
	out := make([]recording.RecordingSegment, 0, len(ranked))
	for _, moment := range ranked {
		if segment, ok := byID[moment.SegmentID]; ok {
			out = append(out, segment)
		}
	}
	return out
}

func WriteUnmatchedSmokes(manifest Manifest) error {
	if manifest.UnmatchedSmokes == "" {
		return nil
	}
	type unmatchedSmoke struct {
		SegmentID string   `json:"segment_id"`
		Player    string   `json:"player,omitempty"`
		Map       string   `json:"map,omitempty"`
		Smoke     SmokeCue `json:"smoke"`
	}
	var out []unmatchedSmoke
	for _, short := range manifest.Shorts {
		for _, smoke := range short.Smokes {
			if smoke.Matched {
				continue
			}
			out = append(out, unmatchedSmoke{
				SegmentID: short.SegmentID,
				Player:    short.Player,
				Map:       short.Map,
				Smoke:     smoke,
			})
		}
	}
	if err := os.MkdirAll(filepath.Dir(manifest.UnmatchedSmokes), 0o750); err != nil {
		return err
	}
	b, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(manifest.UnmatchedSmokes, append(b, '\n'), 0o600)
}

func mediaWorkRequired(manifest Manifest, coversEnabled, skipExisting bool) bool {
	if !skipExisting {
		return len(manifest.Shorts) > 0
	}
	for _, short := range manifest.Shorts {
		if !fileExistsNonEmpty(short.Output) {
			return true
		}
		if coversEnabled && short.CoverPath != "" && !fileExistsNonEmpty(short.CoverPath) {
			return true
		}
		if coversEnabled && short.CoverSheetPath != "" && !fileExistsNonEmpty(short.CoverSheetPath) {
			return true
		}
	}
	return false
}

func fileExistsNonEmpty(path string) bool {
	if path == "" {
		return false
	}
	info, err := os.Stat(path)
	return err == nil && info.Size() > 0 && !info.IsDir()
}

func writePrompts(manifest Manifest) []string {
	var warnings []string
	for _, short := range manifest.Shorts {
		if err := os.MkdirAll(filepath.Dir(short.PromptPath), 0o750); err != nil {
			warnings = append(warnings, fmt.Sprintf("write prompt for %s: %v", short.SegmentID, err))
			continue
		}
		if err := os.WriteFile(short.PromptPath, []byte(GenerateCoverPrompt(short)), 0o600); err != nil {
			warnings = append(warnings, fmt.Sprintf("write prompt for %s: %v", short.SegmentID, err))
		}
	}
	return warnings
}
