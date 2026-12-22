package recording

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
)

const (
	AudioDefectPrefix = "audio defect: "

	AudioStageHLAE    = "HLAE audio"
	AudioStageSegment = "muxed segment"
	AudioStageFinal   = "final video"

	audioStageSegmentOnly = "muxed segment, HLAE audio not checked"

	audioStageMatchSeconds = 0.05
	MaxAudioDefects        = 50
)

func CheckCaptureAudio(ctx context.Context, ffmpegPath string, artifacts []RecordingArtifact) []string {
	if ffmpegPath == "" {
		return []string{"audio defect check skipped: ffmpeg not found"}
	}
	var clips []int
	checked := map[string]bool{}
	for i, artifact := range artifacts {
		if isUsableSegmentClip(artifact) && !checked[artifact.Path] {
			checked[artifact.Path] = true
			clips = append(clips, i)
		}
	}
	failures := make([][]string, len(clips))
	limit := make(chan struct{}, maxConcurrentArtifactProbes)
	var workers sync.WaitGroup
	for n, index := range clips {
		workers.Go(func() {
			limit <- struct{}{}
			defer func() { <-limit }()
			failures[n] = checkClipAudio(ctx, ffmpegPath, &artifacts[index], artifacts)
		})
	}
	workers.Wait()
	return slices.Concat(failures...)
}

func checkClipAudio(ctx context.Context, ffmpegPath string, clip *RecordingArtifact, artifacts []RecordingArtifact) []string {
	var failures []string
	detect := func(stage, path string) ([]AudioDefect, bool) {
		defects, err := DetectAudioDefects(ctx, ffmpegPath, path)
		if err != nil {
			failures = append(failures, fmt.Sprintf("audio check failed for the %s of segment %s: %v", stage, clip.SegmentID, err))
		}
		for i := range defects {
			defects[i].Stage = stage
		}
		return defects, err == nil
	}
	var source []AudioDefect
	stage := audioStageSegmentOnly
	for _, pair := range segmentMediaPairs(artifacts) {
		if pair.segmentID == clip.SegmentID && pair.takeID == clip.TakeID {
			var checked bool
			if source, checked = detect(AudioStageHLAE, pair.audio.Path); checked {
				stage = AudioStageSegment
			}
		}
	}
	found := slices.Clone(source)
	muxed, checked := detect(stage, clip.Path)
	for _, defect := range muxed {
		inSource := slices.ContainsFunc(source, func(s AudioDefect) bool {
			return max(s.Seconds-defect.Seconds, defect.Seconds-s.Seconds) <= audioStageMatchSeconds
		})
		if !inSource {
			found = append(found, defect)
		}
	}
	clip.AudioChecked = checked
	clip.AudioDefects = found[:min(len(found), MaxAudioDefects)]
	return failures
}

func AudioDefectWarnings(artifacts []RecordingArtifact) []string {
	var warnings []string
	for _, artifact := range artifacts {
		for _, defect := range artifact.AudioDefects {
			warnings = append(warnings, fmt.Sprintf("%s%s at %.3fs in take %s of segment %s, first seen in %s",
				AudioDefectPrefix, defect.Kind, defect.Seconds, artifact.TakeID, artifact.SegmentID, defect.Stage))
		}
	}
	return warnings
}

func RefreshAudioWarnings(result *RecordingResult) {
	kept := slices.DeleteFunc(slices.Clone(result.Warnings), func(w string) bool { return strings.HasPrefix(w, AudioDefectPrefix) })
	result.Warnings = append(kept, AudioDefectWarnings(result.Artifacts)...)
}
