package recording

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strconv"
)

const (
	PictureDefectFrozen = "frozen"
	PictureDefectBlack  = "black"

	BlackPictureMinSeconds = 1.0
)

type PictureDefect struct {
	Kind         string  `json:"kind"`
	StartSeconds float64 `json:"start_seconds"`
	Seconds      float64 `json:"seconds"`
	Frames       int     `json:"frames"`
}

func blackRuns(log []byte) []PictureDefect {
	var runs []PictureDefect
	var first, last, pts float64
	frames := 0
	flush := func() {
		if frames > 1 {
			seconds := (last - first) / float64(frames-1) * float64(frames)
			if seconds+frozenPictureRoundingSeconds >= BlackPictureMinSeconds {
				runs = append(runs, PictureDefect{Kind: PictureDefectBlack, StartSeconds: first, Seconds: seconds, Frames: frames})
			}
		}
		frames = 0
	}
	for _, match := range frameLumaLine.FindAllSubmatch(log, -1) {
		if len(match[1]) > 0 {
			pts, _ = strconv.ParseFloat(string(match[1]), 64)
			continue
		}
		luma, err := strconv.ParseFloat(string(match[2]), 64)
		if err != nil || luma > blackFrameYAVGMax {
			flush()
			continue
		}
		if frames == 0 {
			first = pts
		}
		last = pts
		frames++
	}
	flush()
	return runs
}

func (a ClipPictureAnalysis) defects() []PictureDefect {
	defects := slices.Clone(a.BlackRuns)
	for _, run := range a.FrozenRuns {
		black := slices.ContainsFunc(a.BlackRuns, func(b PictureDefect) bool {
			return run.StartSeconds >= b.StartSeconds && run.StartSeconds+run.Seconds <= b.StartSeconds+b.Seconds+frozenPictureRoundingSeconds
		})
		if !black {
			defects = append(defects, PictureDefect{Kind: PictureDefectFrozen, StartSeconds: run.StartSeconds, Seconds: run.Seconds, Frames: run.Frames})
		}
	}
	slices.SortStableFunc(defects, func(x, y PictureDefect) int { return cmp.Compare(x.StartSeconds, y.StartSeconds) })
	return defects
}

var pictureDefectWarning = regexp.MustCompile(`^segment \S+ picture (?:frozen|black) for [\d.]+s from `)

func IsPictureDefectWarning(warning string) bool {
	return pictureDefectWarning.MatchString(warning)
}

func PictureDefectWarnings(artifact RecordingArtifact) []string {
	warnings := make([]string, 0, len(artifact.PictureDefects))
	for _, defect := range artifact.PictureDefects {
		detail := fmt.Sprintf("(%d repeated frames); the capture stopped delivering new frames", defect.Frames)
		if defect.Kind == PictureDefectBlack {
			detail = fmt.Sprintf("(%d dark frames); the capture did not draw the game", defect.Frames)
		}
		warnings = append(warnings, fmt.Sprintf("segment %s picture %s for %.3fs from %.3fs %s",
			artifact.SegmentID, defect.Kind, defect.Seconds, defect.StartSeconds, detail))
	}
	return warnings
}
