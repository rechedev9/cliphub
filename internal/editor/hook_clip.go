package editor

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/moments"
	"github.com/rechedev9/cliphub/internal/recording"
)

const (
	bestKillHookPreSeconds  = 1.25
	bestKillHookPostSeconds = 0.75
	bestKillHookTarget      = 2.0
	bestKillHookMin         = 0.5
)

func normalizeHookMode(mode string) (string, error) {
	mode = strings.ToLower(strings.TrimSpace(mode))
	switch mode {
	case "", HookModeNone, HookModeBestKill, HookModeText:
		return mode, nil
	default:
		return "", fmt.Errorf("unknown hook mode %q", mode)
	}
}

func normalizeHookVariants(variants []string) ([]string, error) {
	if len(variants) == 0 {
		return nil, nil
	}
	seen := make(map[string]bool, len(variants))
	out := make([]string, 0, len(variants))
	for _, raw := range variants {
		mode, err := normalizeHookMode(raw)
		if err != nil {
			return nil, err
		}
		if mode == "" || seen[mode] {
			continue
		}
		seen[mode] = true
		out = append(out, mode)
	}
	if len(out) > 3 {
		return nil, fmt.Errorf("at most 3 hook variants are allowed")
	}
	if len(out) == 0 {
		return nil, nil
	}
	return out, nil
}

func resolveHookSelection(hookMode string, hookVariants []string, hookText bool) (string, []string, bool, error) {
	mode, err := normalizeHookMode(hookMode)
	if err != nil {
		return "", nil, false, err
	}
	variants, err := normalizeHookVariants(hookVariants)
	if err != nil {
		return "", nil, false, err
	}
	if mode != "" && len(variants) > 0 {
		return "", nil, false, fmt.Errorf("hook-mode and hook-variants cannot be used together")
	}
	if len(variants) == 1 && mode == "" {
		mode = variants[0]
		variants = nil
	}
	switch mode {
	case HookModeText:
		hookText = true
	case HookModeNone, HookModeBestKill:
		hookText = false
	}
	if len(variants) >= 2 {
		hookText = false
	}
	return mode, variants, hookText, nil
}

func attachBestKillHook(result recording.RecordingResult, short ShortEdit) ShortEdit {
	hookPart, ok := bestKillHookPart(result, short)
	if !ok {
		return short
	}
	if len(short.Parts) == 0 {
		main := ShortPart{
			SegmentID:       short.SegmentID,
			Input:           short.Input,
			SourceArtifact:  short.SourceArtifact,
			DurationSeconds: short.DurationSeconds,
			Kills:           slices.Clone(short.Kills),
			Player:          short.Player,
		}
		for _, seg := range result.Plan.Segments {
			if seg.ID == short.SegmentID {
				main.TickStart = seg.TickStart
				main.TickEnd = seg.TickEnd
				main.CaptureTickStart = recording.EffectiveRecordStartTick(seg, result.Plan.Tickrate)
				main.CaptureTickEnd = recording.EffectiveRecordEndTick(seg, result.Plan)
				break
			}
		}
		short.Parts = []ShortPart{main}
		short.Tickrate = result.Plan.Tickrate
	}
	hookDur := compilationPartDuration(short, hookPart)
	parts := slices.Clone(short.Parts)
	for i := range parts {
		parts[i].TimelineStartSeconds = roundMillis(parts[i].TimelineStartSeconds + hookDur)
	}
	short.Parts = append([]ShortPart{hookPart}, parts...)
	kills := slices.Clone(short.Kills)
	for i := range kills {
		kills[i].TimeSeconds = roundMillis(kills[i].TimeSeconds + hookDur)
	}
	short.Kills = kills
	short.DurationSeconds = roundMillis(short.DurationSeconds + hookDur)
	if short.CoverPath != "" || short.CoverFirstFrame || short.CoverTimeSeconds > 0 {
		short.CoverTimeSeconds = roundMillis(short.CoverTimeSeconds + hookDur)
	}
	return short
}

func bestKillHookPart(result recording.RecordingResult, short ShortEdit) (ShortPart, bool) {
	if result.Plan.Tickrate <= 0 {
		return ShortPart{}, false
	}
	partBySegment := map[string]ShortPart{}
	if len(short.Parts) == 0 {
		if short.SegmentID != "" && short.Input != "" {
			partBySegment[short.SegmentID] = ShortPart{
				SegmentID:       short.SegmentID,
				Input:           short.Input,
				SourceArtifact:  short.SourceArtifact,
				DurationSeconds: short.DurationSeconds,
				Player:          short.Player,
			}
		}
	} else {
		for _, part := range short.Parts {
			if part.IsHook || isVictimReplayPart(part) || part.SegmentID == "" {
				continue
			}
			if _, exists := partBySegment[part.SegmentID]; !exists {
				partBySegment[part.SegmentID] = part
			}
		}
	}
	if len(partBySegment) == 0 {
		return ShortPart{}, false
	}
	segByID := map[string]recording.RecordingSegment{}
	filteredPlan := result.Plan.ToKillPlan()
	filteredPlan.Segments = nil
	for _, seg := range result.Plan.Segments {
		if _, ok := partBySegment[seg.ID]; !ok {
			continue
		}
		segByID[seg.ID] = seg
		if kpSeg, ok := findKillPlanSegment(result.Plan.ToKillPlan(), seg.ID); ok {
			filteredPlan.Segments = append(filteredPlan.Segments, kpSeg)
		}
	}
	if len(filteredPlan.Segments) == 0 {
		return ShortPart{}, false
	}
	for _, m := range moments.Rank(filteredPlan) {
		seg, ok := segByID[m.SegmentID]
		part, hasPart := partBySegment[m.SegmentID]
		if !ok || !hasPart || part.Input == "" {
			continue
		}
		cues := killCues(seg, result.Plan.Tickrate)
		if len(cues) == 0 {
			continue
		}
		cue := peakKillCue(seg, cues)
		clipDur := part.DurationSeconds
		if clipDur <= 0 {
			clipDur = tailTrimmedDuration(cues, clipDuration(seg, result.Plan.Tickrate, 0), short.TailTrimSeconds)
		}
		if clipDur <= 0 {
			continue
		}
		start, dur, ok := bestKillHookWindow(cue.TimeSeconds, clipDur)
		if !ok {
			continue
		}
		return ShortPart{
			SegmentID:          seg.ID + "-hook",
			Input:              part.Input,
			SourceArtifact:     part.SourceArtifact,
			SourceStartSeconds: start,
			DurationSeconds:    dur,
			Player:             partPlayer(result.Plan, seg),
			IsHook:             true,
		}, true
	}
	return ShortPart{}, false
}

func findKillPlanSegment(plan killplan.Plan, id string) (killplan.Segment, bool) {
	for _, seg := range plan.Segments {
		if seg.ID == id {
			return seg, true
		}
	}
	return killplan.Segment{}, false
}

func peakKillCue(seg recording.RecordingSegment, cues []KillCue) KillCue {
	byTick := make(map[int]killplan.Kill, len(seg.Kills))
	for _, k := range seg.Kills {
		byTick[k.Tick] = k
	}
	best := cues[0]
	bestScore := -1
	for _, cue := range cues {
		k, ok := byTick[cue.Tick]
		score := 0
		if ok {
			if k.Headshot {
				score += 2
			}
			if k.NoScope {
				score += 3
			}
			if k.ThroughSmoke {
				score += 2
			}
			if k.AttackerBlind {
				score += 2
			}
			if k.Wallbang {
				score += 2
			}
			if k.Flick {
				score += 2
			}
			switch strings.ToLower(strings.TrimSpace(k.Weapon)) {
			case "awp", "deagle":
				score++
			}
		}
		if score >= bestScore {
			bestScore = score
			best = cue
		}
	}
	return best
}

func bestKillHookWindow(killTime, clipDuration float64) (float64, float64, bool) {
	if clipDuration < bestKillHookMin {
		return 0, 0, false
	}
	start := max(0.0, killTime-bestKillHookPreSeconds)
	end := min(clipDuration, killTime+bestKillHookPostSeconds)
	if end-start < bestKillHookTarget {
		if start == 0 {
			end = min(clipDuration, bestKillHookTarget)
		} else if end >= clipDuration {
			start = max(0.0, clipDuration-bestKillHookTarget)
		}
	}
	dur := roundMillis(end - start)
	if dur < bestKillHookMin {
		return 0, 0, false
	}
	return roundMillis(start), dur, true
}

func buildCompiledManifest(result recording.RecordingResult, opts ManifestOptions, manifest *Manifest, compiledOpts compiledShortOptions, hookMode string, hookVariants []string, effectsSource effectsSource) error {
	rhythmPlan := result.Plan.ToKillPlan()
	rhythmPlan.Segments = nil
	for _, segment := range result.Plan.ToKillPlan().Segments {
		if len(compiledOpts.Selected) > 0 && !compiledOpts.Selected[segment.ID] {
			continue
		}
		if opts.Limit > 0 && len(rhythmPlan.Segments) >= opts.Limit {
			break
		}
		if _, ok := compiledOpts.ClipBySegment[segment.ID]; ok {
			rhythmPlan.Segments = append(rhythmPlan.Segments, segment)
		}
	}
	rhythmSync, err := loadRhythmSyncForRender(opts.RhythmPath, opts.MusicPath, rhythmPlan, opts.TailTrimSeconds)
	if err != nil {
		return err
	}
	if opts.VictimReplay && rhythmSync != nil {
		manifest.Warnings = append(manifest.Warnings, "victim replays are skipped in a beat-synced compilation")
	}
	compiledOpts.RhythmSync = rhythmSync
	compiledOpts.VoiceTracks, compiledOpts.VoiceTickrate = loadVoiceTracks(opts.VoiceDir)
	compiled, err := buildCompiledShort(result, opts, compiledOpts)
	if err != nil {
		return err
	}
	if compiled.SegmentID != "" {
		for _, part := range compiled.Parts {
			manifest.Warnings = append(manifest.Warnings, ValidateSourceArtifact(part.SourceArtifact, result.Plan.Stream)...)
			manifest.Warnings = append(manifest.Warnings, killCueTailMarginWarnings(part.SegmentID, part.Kills, part.DurationSeconds)...)
		}
		if len(hookVariants) >= 2 {
			manifest.Shorts = append(manifest.Shorts, expandHookVariants(result, opts, compiled, hookVariants, compiledOpts.CoverSheets, compiledOpts.QualityChecks)...)
		} else {
			compiled.HookMode = hookMode
			if hookMode == HookModeBestKill {
				compiled = attachBestKillHook(result, compiled)
			}
			manifest.Shorts = append(manifest.Shorts, withEndCardHold(compiled))
		}
	}
	if len(manifest.Shorts) == 0 {
		manifest.Warnings = append(manifest.Warnings, "segment selection produced no shorts")
	}
	return applyEffectsToManifest(manifest, effectsSource, opts.FFmpegPath, opts.KillfeedFrameProbe)
}

func expandHookVariants(result recording.RecordingResult, opts ManifestOptions, base ShortEdit, variants []string, coverSheets, qualityChecks bool) []ShortEdit {
	shorts := make([]ShortEdit, 0, len(variants))
	logDir := filepath.Join(opts.OutputDir, "logs")
	for idx, mode := range variants {
		variantID := "hook-" + mode
		edit := base
		edit.Parts = slices.Clone(base.Parts)
		edit.Kills = slices.Clone(base.Kills)
		edit.Hashtags = slices.Clone(base.Hashtags)
		edit.VoiceTracks = slices.Clone(base.VoiceTracks)
		edit.Index = idx + 1
		edit.SegmentID = variantID
		edit.HookMode = mode
		edit.HookText = mode == HookModeText
		fileBase := fmt.Sprintf("short-%03d-%s", edit.Index, variantID)
		edit.Output = filepath.Join(opts.OutputDir, fileBase+".mp4")
		edit.PromptPath = filepath.Join(opts.OutputDir, "prompts", fileBase+"-cover.md")
		publishBase := fmt.Sprintf("%02d_%s_%s", edit.Index, variantID, publishCompiledFileBase(edit.Index, edit.Player, edit.Map, edit.KillCount, edit.PrimaryWeapon))
		edit.PublishPath = filepath.Join(opts.PublishDir, publishBase+".mp4")
		edit.CaptionPath = filepath.Join(opts.PublishDir, publishBase+".caption.txt")
		if opts.CoversEnabled {
			edit.CoverPath = filepath.Join(opts.PublishDir, publishBase+".cover.jpg")
			if coverSheets {
				edit.CoverSheetPath = filepath.Join(opts.PublishDir, publishBase+".sheet.jpg")
			}
		} else {
			edit.CoverPath = ""
			edit.CoverSheetPath = ""
		}
		edit.RenderLogPath = filepath.Join(logDir, fileBase+"-render.log")
		if qualityChecks {
			edit.QualityLogPath = filepath.Join(logDir, fileBase+"-quality.log")
		} else {
			edit.QualityLogPath = ""
		}
		if mode == HookModeBestKill {
			edit = attachBestKillHook(result, edit)
		}
		shorts = append(shorts, withEndCardHold(edit))
	}
	return shorts
}
