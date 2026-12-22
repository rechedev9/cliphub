package workers

import (
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/recording"
)

func renderPictureWarnings(captured recording.RecordingResult, segmentIDs []string, victimReplay bool) []string {
	var warnings []string
	for _, artifact := range captured.Artifacts {
		id, replay := strings.CutSuffix(artifact.SegmentID, recording.VictimReplaySuffix)
		if replay && !victimReplay || len(segmentIDs) > 0 && !slices.Contains(segmentIDs, id) {
			continue
		}
		warnings = append(warnings, recording.PictureDefectWarnings(artifact)...)
	}
	return warnings
}
