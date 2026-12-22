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

func renderAudioWarnings(ctx context.Context, ffmpegPath string, captured recording.RecordingResult, segmentIDs []string, shorts []editor.ShortResult) []string {
	var used []recording.RecordingArtifact
	for _, artifact := range captured.Artifacts {
		id := strings.TrimSuffix(artifact.SegmentID, recording.VictimReplaySuffix)
		if len(segmentIDs) == 0 || slices.Contains(segmentIDs, id) {
			used = append(used, artifact)
		}
	}
	warnings := recording.AudioDefectWarnings(used)
	origin := "first seen in " + recording.AudioStageFinal
	if len(warnings) > 0 {
		origin = "seen in " + recording.AudioStageFinal + "; its capture already has audio defects"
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
		for _, defect := range defects {
			warnings = append(warnings, fmt.Sprintf("%s%s at %.3fs in video %s, %s",
				recording.AudioDefectPrefix, defect.Kind, defect.Seconds, short.SegmentID, origin))
		}
	}
	return warnings
}
