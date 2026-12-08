package recording

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"os/exec"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
)

const (
	// FrozenPictureMinSeconds is the shortest repeated-picture run reported as a
	// freeze. Calibration against real captures: docs/incidents.md.
	FrozenPictureMinSeconds = 0.25
	// Largest per-pixel luma change the encoder leaves between two frames of one
	// unchanged picture; real low-motion gameplay always exceeds it somewhere.
	frozenPictureLumaTolerance = 8
	// Frame times are whole microseconds, so an exact run can read a hair short.
	frozenPictureRoundingSeconds = 0.001

	PictureInvalidPrefix      = "capture_picture_invalid:"
	blackFrameYAVGMax         = 24.0
	invalidPureBlackYAVGMax   = 18.0
	invalidBlackMeanYAVGMax   = 24.0
	invalidBlackFrameFraction = 0.85
	invalidFrozenClipFraction = 0.70
	invalidFrozenMinSeconds   = 1.0
	invalidPictureMinFrames   = 10
)

// blackframe logs one line per marked frame; last_keyframe is the index of the
// latest keyframe it saw, marked or not.
var (
	blackframeLine      = regexp.MustCompile(`frame:(\d+) pblack:\d+ pts:\S+ t:(-?[\d.]+) type:\S+ last_keyframe:(-?\d+)`)
	metadataPtsTimeLine = regexp.MustCompile(`pts_time:(-?[\d.]+)`)
	signalstatsYAVGLine = regexp.MustCompile(`lavfi\.signalstats\.YAVG=([0-9.]+)`)
)

// FrozenRun is a stretch of video whose frames repeat the picture before them.
type FrozenRun struct {
	StartSeconds float64
	Seconds      float64
	Frames       int
}

type ClipPictureAnalysis struct {
	FrozenRuns      []FrozenRun
	FrameCount      int
	DarkFrameCount  int
	MeanYAVG        float64
	MinYAVG         float64
	DurationSeconds float64
	FrozenSeconds   float64
	FrozenFrames    int
}

type InvalidSegmentPicture struct {
	SegmentID string
	Reason    string
}

type PictureQualityReport struct {
	Warnings []string
	Invalid  []InvalidSegmentPicture
}

func AnalyzeClipPicture(ctx context.Context, ffmpegPath, path string) (ClipPictureAnalysis, error) {
	filter := fmt.Sprintf(
		"signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG,extractplanes=y,tblend=all_mode=difference,blackframe=amount=100:threshold=%d",
		frozenPictureLumaTolerance+1,
	)
	cmd := exec.CommandContext(ctx, ffmpegPath, "-hide_banner", "-nostats", "-nostdin", "-v", "info",
		"-i", path, "-map", "0:v:0", "-vf", filter, "-f", "null", "-")
	var log bytes.Buffer
	cmd.Stderr = &log
	if err := cmd.Run(); err != nil {
		lines := bytes.Split(bytes.TrimSpace(log.Bytes()), []byte("\n"))
		return ClipPictureAnalysis{}, fmt.Errorf("ffmpeg frame difference: %w: %s", err, bytes.TrimSpace(lines[len(lines)-1]))
	}
	runs, err := frozenRuns(log.Bytes())
	if err != nil {
		return ClipPictureAnalysis{}, err
	}
	analysis := parseYAVGStats(log.Bytes())
	analysis.FrozenRuns = runs
	for _, run := range runs {
		analysis.FrozenSeconds += run.Seconds
		analysis.FrozenFrames += run.Frames
	}
	return analysis, nil
}

func parseYAVGStats(log []byte) ClipPictureAnalysis {
	var out ClipPictureAnalysis
	minYAVG := math.Inf(1)
	var sumYAVG float64
	for _, match := range signalstatsYAVGLine.FindAllSubmatch(log, -1) {
		yavg, err := strconv.ParseFloat(string(match[1]), 64)
		if err != nil {
			continue
		}
		out.FrameCount++
		sumYAVG += yavg
		if yavg < minYAVG {
			minYAVG = yavg
		}
		if yavg <= blackFrameYAVGMax {
			out.DarkFrameCount++
		}
	}
	if out.FrameCount > 0 {
		out.MeanYAVG = sumYAVG / float64(out.FrameCount)
		out.MinYAVG = minYAVG
	}
	ptsMatches := metadataPtsTimeLine.FindAllSubmatch(log, -1)
	if len(ptsMatches) > 1 {
		firstPTS, err1 := strconv.ParseFloat(string(ptsMatches[0][1]), 64)
		lastPTS, err2 := strconv.ParseFloat(string(ptsMatches[len(ptsMatches)-1][1]), 64)
		if err1 == nil && err2 == nil && lastPTS > firstPTS {
			out.DurationSeconds = (lastPTS - firstPTS) / float64(len(ptsMatches)-1) * float64(len(ptsMatches))
		}
	}
	return out
}

// frozenRuns groups the marked frames into runs. A keyframe re-encodes a still
// picture past the tolerance, so a single unmarked keyframe does not end a run.
func frozenRuns(log []byte) ([]FrozenRun, error) {
	var runs []FrozenRun
	var firstIndex, lastIndex int64
	var first, last float64
	open := false
	flush := func() {
		frames := lastIndex - firstIndex + 1
		if open && frames > 1 {
			seconds := (last - first) / float64(frames-1) * float64(frames)
			if seconds+frozenPictureRoundingSeconds >= FrozenPictureMinSeconds {
				runs = append(runs, FrozenRun{StartSeconds: first, Seconds: seconds, Frames: int(frames)})
			}
		}
		open = false
	}
	for _, match := range blackframeLine.FindAllSubmatch(log, -1) {
		index, indexErr := strconv.ParseInt(string(match[1]), 10, 64)
		seconds, secondsErr := strconv.ParseFloat(string(match[2]), 64)
		keyframe, keyframeErr := strconv.ParseInt(string(match[3]), 10, 64)
		if indexErr != nil || secondsErr != nil || keyframeErr != nil {
			return nil, fmt.Errorf("parse frame difference output %q", match[0])
		}
		acrossKeyframe := index == lastIndex+2 && keyframe == lastIndex+1
		if open && index != lastIndex+1 && !acrossKeyframe {
			flush()
		}
		if !open {
			firstIndex, first, open = index, seconds, true
		}
		lastIndex, last = index, seconds
	}
	flush()
	return runs, nil
}

// FrozenPictureWarnings checks every usable segment clip and returns one
// message per frozen run or failed check. The caller decides whether to fail.
func FrozenPictureWarnings(ctx context.Context, ffmpegPath string, artifacts []RecordingArtifact) []string {
	return EvaluatePictureQuality(ctx, ffmpegPath, artifacts).Warnings
}

func EvaluatePictureQuality(ctx context.Context, ffmpegPath string, artifacts []RecordingArtifact) PictureQualityReport {
	var clips []RecordingArtifact
	for _, artifact := range artifacts {
		if isUsableSegmentClip(artifact) {
			clips = append(clips, artifact)
		}
	}
	if len(clips) == 0 {
		return PictureQualityReport{}
	}
	if ffmpegPath == "" {
		return PictureQualityReport{Warnings: []string{"frozen picture check skipped: ffmpeg not found"}}
	}
	perWarnings := make([][]string, len(clips))
	perInvalid := make([]*InvalidSegmentPicture, len(clips))
	limit := make(chan struct{}, maxConcurrentArtifactProbes)
	var workers sync.WaitGroup
	for i, clip := range clips {
		workers.Go(func() {
			limit <- struct{}{}
			defer func() { <-limit }()
			perWarnings[i], perInvalid[i] = evaluateClipPictureQuality(ctx, ffmpegPath, clip)
		})
	}
	workers.Wait()
	var invalid []InvalidSegmentPicture
	for _, item := range perInvalid {
		if item != nil {
			invalid = append(invalid, *item)
		}
	}
	return PictureQualityReport{
		Warnings: slices.Concat(perWarnings...),
		Invalid:  invalid,
	}
}

func evaluateClipPictureQuality(ctx context.Context, ffmpegPath string, clip RecordingArtifact) ([]string, *InvalidSegmentPicture) {
	analysis, err := AnalyzeClipPicture(ctx, ffmpegPath, clip.Path)
	if err != nil {
		return []string{fmt.Sprintf("segment %s frozen picture check failed: %v", clip.SegmentID, err)}, nil
	}
	if reason := invalidClipPictureReason(clip, analysis); reason != "" {
		return []string{fmt.Sprintf("segment %s %s", clip.SegmentID, reason)}, &InvalidSegmentPicture{
			SegmentID: clip.SegmentID,
			Reason:    reason,
		}
	}
	warnings := make([]string, 0, len(analysis.FrozenRuns))
	for _, run := range analysis.FrozenRuns {
		warnings = append(warnings, fmt.Sprintf(
			"segment %s picture frozen for %.3fs from %.3fs (%d repeated frames); the capture stopped delivering new frames",
			clip.SegmentID, run.Seconds, run.StartSeconds, run.Frames))
	}
	return warnings, nil
}

func invalidClipPictureReason(clip RecordingArtifact, analysis ClipPictureAnalysis) string {
	if analysis.FrameCount > 0 {
		if analysis.MeanYAVG < invalidPureBlackYAVGMax {
			return fmt.Sprintf("black picture (mean luma %.1f)", analysis.MeanYAVG)
		}
		darkFrac := float64(analysis.DarkFrameCount) / float64(analysis.FrameCount)
		if analysis.FrameCount >= invalidPictureMinFrames && darkFrac >= invalidBlackFrameFraction && analysis.MeanYAVG <= invalidBlackMeanYAVGMax {
			return fmt.Sprintf("black picture (%.0f%% dark frames, mean luma %.1f)", darkFrac*100, analysis.MeanYAVG)
		}
	}
	duration := clip.DurationSeconds
	if duration <= 0 {
		duration = analysis.DurationSeconds
	}
	frameFrac := 0.0
	if analysis.FrameCount > 1 {
		frameFrac = float64(analysis.FrozenFrames) / float64(analysis.FrameCount)
	}
	durFrac := 0.0
	if duration > 0 {
		durFrac = analysis.FrozenSeconds / duration
	}
	frozenFrac := max(durFrac, frameFrac)
	if analysis.FrameCount >= invalidPictureMinFrames && analysis.FrozenSeconds >= invalidFrozenMinSeconds && frozenFrac >= invalidFrozenClipFraction {
		return fmt.Sprintf("frozen picture (%.1fs frozen, %.0f%% of clip)", analysis.FrozenSeconds, min(frozenFrac, 1.0)*100)
	}
	return ""
}

func FormatPictureInvalidError(invalid []InvalidSegmentPicture) error {
	if len(invalid) == 0 {
		return nil
	}
	parts := make([]string, len(invalid))
	for i, item := range invalid {
		parts[i] = fmt.Sprintf("%s (%s)", item.SegmentID, item.Reason)
	}
	return fmt.Errorf("%s %s; disable overlays or check CS2 video settings and retry", PictureInvalidPrefix, strings.Join(parts, ", "))
}
