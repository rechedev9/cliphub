package workers

import (
	"strings"

	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

func renderPictureWarnings(captured recording.RecordingResult, edit renderplan.EditRequest) ([]string, error) {
	if edit.FullDemo != nil {
		effective, err := effectiveFullDemo(captured, *edit.FullDemo)
		if err != nil {
			return nil, err
		}
		return captured.FullDemoPictureWarnings(effective)
	}
	var warnings []string
	for _, artifact := range captured.Artifacts {
		if strings.HasSuffix(artifact.SegmentID, recording.VictimReplaySuffix) && !edit.VictimReplay {
			continue
		}
		warnings = append(warnings, recording.PictureDefectWarnings(artifact)...)
	}
	return warnings, nil
}
