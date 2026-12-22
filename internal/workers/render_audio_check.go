package workers

import (
	"cmp"
	"context"
	"fmt"
	"os"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/recording"
)

func renderAudioWarnings(ctx context.Context, ffmpegPath string, captured recording.RecordingResult, shorts []editor.ShortResult) []string {
	videos := map[string][]string{}
	for _, short := range shorts {
		for _, id := range shortCaptureIDs(short) {
			videos[id] = append(videos[id], short.SegmentID)
		}
	}
	var warnings []string
	defective := map[string]bool{}
	for _, artifact := range captured.Artifacts {
		names := videos[artifact.SegmentID]
		if len(names) == 0 {
			continue
		}
		for _, warning := range recording.AudioDefectWarnings([]recording.RecordingArtifact{artifact}) {
			warnings = append(warnings, warning+"; in video "+strings.Join(names, ", "))
			defective[artifact.SegmentID] = true
		}
	}
	ffmpegPath = cmp.Or(ffmpegPath, recording.FindFFmpeg())
	if ffmpegPath == "" {
		return warnings
	}
	for _, short := range shorts {
		path := cmp.Or(short.PublishPath, short.Output)
		if _, err := os.Stat(path); err != nil {
			continue
		}
		defects, err := recording.DetectAudioDefects(ctx, ffmpegPath, path)
		if err != nil {
			warnings = append(warnings, fmt.Sprintf("audio check failed for the %s of %s: %v", recording.AudioStageFinal, short.SegmentID, err))
			continue
		}
		defects, err = withoutEditedSilences(ctx, ffmpegPath, short, defects)
		if err != nil {
			warnings = append(warnings, fmt.Sprintf("audio check failed for the music of %s: %v", short.SegmentID, err))
		}
		origin := "first seen in " + recording.AudioStageFinal
		if slices.ContainsFunc(shortCaptureIDs(short), func(id string) bool { return defective[id] }) {
			origin = "seen in " + recording.AudioStageFinal + "; its capture already has audio defects"
		}
		for _, defect := range defects {
			warnings = append(warnings, fmt.Sprintf("%s%s at %.3fs in video %s, %s",
				recording.AudioDefectPrefix, defect.Kind, defect.Seconds, short.SegmentID, origin))
		}
	}
	return warnings
}

func shortCaptureIDs(short editor.ShortResult) []string {
	if len(short.Parts) == 0 {
		return []string{cmp.Or(short.SourceArtifact.SegmentID, short.SegmentID)}
	}
	var ids []string
	for _, part := range short.Parts {
		id := cmp.Or(part.SourceArtifact.SegmentID, part.SegmentID)
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	return ids
}

func withoutEditedSilences(ctx context.Context, ffmpegPath string, short editor.ShortResult, defects []recording.AudioDefect) ([]recording.AudioDefect, error) {
	kept := slices.DeleteFunc(slices.Clone(defects), func(defect recording.AudioDefect) bool {
		return defect.Kind == recording.AudioDefectGap && slices.ContainsFunc(short.Parts, func(part editor.ShortPart) bool {
			end := part.TimelineStartSeconds + part.DurationSeconds
			return part.GapBeforeSeconds > 0 && defect.Within(part.TimelineStartSeconds-part.GapBeforeSeconds, part.TimelineStartSeconds) ||
				part.HoldAfterSeconds > 0 && defect.Within(end, end+part.HoldAfterSeconds)
		})
	})
	if short.MusicPath == "" {
		return kept, nil
	}
	return recording.DropMusicSilences(ctx, ffmpegPath, recording.MusicBed{Path: short.MusicPath, Filter: short.MusicFilter}, kept)
}
