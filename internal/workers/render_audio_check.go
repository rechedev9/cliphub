package workers

import (
	"cmp"
	"context"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/tasks"
)

const sourceWindowMarginSeconds = 0.2

type renderAudioCheck struct {
	jobID    uuid.UUID
	ffmpeg   string
	captured recording.RecordingResult
	shorts   []editor.ShortResult
}

func (c renderAudioCheck) warnings(ctx context.Context) []string {
	faulty := map[string]bool{}
	var capture []string
	for _, artifact := range c.captured.Artifacts {
		for _, defect := range artifact.AudioDefects {
			var videos []string
			for _, short := range c.shorts {
				if usesCaptureSecond(short, artifact.SegmentID, defect.Seconds) {
					videos = append(videos, short.SegmentID)
					faulty[short.SegmentID] = true
				}
			}
			if len(videos) > 0 {
				one := artifact
				one.AudioDefects = []recording.AudioDefect{defect}
				capture = append(capture, recording.AudioDefectWarnings([]recording.RecordingArtifact{one})[0]+"; in video "+strings.Join(videos, ", "))
			}
		}
	}
	var warnings []string
	ffmpeg := cmp.Or(c.ffmpeg, recording.FindFFmpeg())
	for _, short := range c.shorts {
		path := cmp.Or(short.PublishPath, short.Output)
		if _, err := os.Stat(path); err != nil {
			continue
		}
		if ffmpeg == "" {
			warnings = append(warnings, uncheckedVideo(short))
			continue
		}
		defects, err := recording.DetectAudioDefects(ctx, ffmpeg, path)
		if err != nil {
			logWorkerError(c.jobID, tasks.TypeRenderVariant+" audio check", err)
			warnings = append(warnings, uncheckedVideo(short))
			continue
		}
		defects = withoutEditDefects(short, defects)
		if short.MusicPath != "" {
			bed := recording.MusicBed{Path: short.MusicPath, Filter: short.MusicFilter}
			if defects, err = recording.DropMusicDefects(ctx, ffmpeg, bed, defects); err != nil {
				logWorkerError(c.jobID, tasks.TypeRenderVariant+" music check", err)
				warnings = append(warnings, recording.AudioDefectPrefix+"could not check the music of video "+short.SegmentID)
			}
		}
		origin := "first seen in " + recording.AudioStageFinal
		if faulty[short.SegmentID] {
			origin = "seen in " + recording.AudioStageFinal + "; its capture already has audio defects"
		} else if !c.captureChecked(short) {
			origin = "seen in " + recording.AudioStageFinal + "; its capture was not checked"
		}
		for _, defect := range defects[:min(len(defects), recording.MaxAudioDefects)] {
			warnings = append(warnings, fmt.Sprintf("%s%s at %.3fs in video %s, %s",
				recording.AudioDefectPrefix, defect.Kind, defect.Seconds, short.SegmentID, origin))
		}
		if more := len(defects) - recording.MaxAudioDefects; more > 0 {
			warnings = append(warnings, fmt.Sprintf("%s%d more in video %s", recording.AudioDefectPrefix, more, short.SegmentID))
		}
	}
	return append(warnings, capture...)
}

func uncheckedVideo(short editor.ShortResult) string {
	return recording.AudioDefectPrefix + "could not check video " + short.SegmentID
}

func (c renderAudioCheck) captureChecked(short editor.ShortResult) bool {
	for _, part := range shortParts(short) {
		if !slices.ContainsFunc(c.captured.Artifacts, func(a recording.RecordingArtifact) bool {
			return a.AudioChecked && a.SegmentID == captureID(part)
		}) {
			return false
		}
	}
	return true
}

func shortParts(short editor.ShortResult) []editor.ShortPart {
	if len(short.Parts) > 0 {
		return short.Parts
	}
	return []editor.ShortPart{{SegmentID: short.SegmentID, SourceArtifact: short.SourceArtifact, DurationSeconds: short.DurationSeconds}}
}

func captureID(part editor.ShortPart) string {
	return cmp.Or(part.SourceArtifact.SegmentID, part.SegmentID)
}

func usesCaptureSecond(short editor.ShortResult, segmentID string, seconds float64) bool {
	return slices.ContainsFunc(shortParts(short), func(part editor.ShortPart) bool {
		if captureID(part) != segmentID {
			return false
		}
		if part.DurationSeconds <= 0 {
			return true
		}
		start := part.SourceStartSeconds
		if short.FullDemo != nil && short.FullDemo.Effective.Clock.TickRate > 0 {
			start = float64(part.TickStart-part.CaptureTickStart) / float64(short.FullDemo.Effective.Clock.TickRate)
		}
		length := part.DurationSeconds
		if part.Speed > 0 {
			length *= part.Speed
		}
		return seconds >= start-sourceWindowMarginSeconds && seconds <= start+length+sourceWindowMarginSeconds
	})
}

func withoutEditDefects(short editor.ShortResult, defects []recording.AudioDefect) []recording.AudioDefect {
	return slices.DeleteFunc(defects, func(defect recording.AudioDefect) bool {
		return slices.ContainsFunc(short.Parts, func(part editor.ShortPart) bool {
			start, end := part.TimelineStartSeconds, part.TimelineStartSeconds+part.DurationSeconds
			return defect.AtCut(start) || defect.AtCut(end) ||
				part.GapBeforeSeconds > 0 && defect.MadeBySilence(start-part.GapBeforeSeconds, start) ||
				part.HoldAfterSeconds > 0 && defect.MadeBySilence(end, end+part.HoldAfterSeconds)
		})
	})
}
