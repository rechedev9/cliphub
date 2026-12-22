package recording

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"math"
	"slices"
)

const (
	silenceEdgeSeconds = 0.03
	musicLeadWindows   = 50
	musicMinAudibleRMS = 0.003
	musicTailSeconds   = 0.1
	musicDecodeRate    = "48000"
)

type MusicBed struct {
	Path   string
	Filter string
}

func (d AudioDefect) Within(start, end float64) bool {
	return d.Seconds >= start-silenceEdgeSeconds && d.EndSeconds <= end+silenceEdgeSeconds
}

func DropMusicSilences(ctx context.Context, ffmpegPath string, bed MusicBed, defects []AudioDefect) ([]AudioDefect, error) {
	last := 0.0
	for _, defect := range defects {
		if defect.Kind == AudioDefectGap {
			last = max(last, defect.EndSeconds)
		}
	}
	if last == 0 {
		return defects, nil
	}
	levels, err := musicLevels(ctx, ffmpegPath, bed, last+musicTailSeconds)
	if err != nil {
		return defects, err
	}
	return slices.DeleteFunc(slices.Clone(defects), func(defect AudioDefect) bool {
		return defect.Kind == AudioDefectGap && wentSilent(levels, defect)
	}), nil
}

func wentSilent(levels []float64, gap AudioDefect) bool {
	start := int(math.Round(gap.Seconds / gapEnvelopeSeconds))
	end := int(math.Round(gap.EndSeconds / gapEnvelopeSeconds))
	if start <= 0 || end > len(levels) || end-start < gapMinWindows {
		return false
	}
	before := slices.Max(levels[max(0, start-musicLeadWindows):start])
	during := slices.Max(levels[start+1 : end-1])
	return before >= musicMinAudibleRMS && during <= before*gapDropRatio
}

func musicLevels(ctx context.Context, ffmpegPath string, bed MusicBed, seconds float64) ([]float64, error) {
	args := []string{"-stream_loop", "-1", "-i", bed.Path, "-map", "0:a:0", "-af", cmp.Or(bed.Filter, "anull"),
		"-ar", musicDecodeRate, "-t", fmt.Sprintf("%.3f", seconds)}
	var levels []float64
	err := decodeWAV(ctx, ffmpegPath, args, func(r io.Reader) error {
		rate, err := readWAVHeader(r)
		if err != nil {
			return err
		}
		raw := make([]byte, rate*audioChannels*2)
		for {
			var second [audioChannels][]float64
			last, err := readSamples(r, raw, &second)
			if err != nil {
				return err
			}
			for _, power := range envelope(second, rate) {
				levels = append(levels, math.Sqrt(power))
			}
			if last {
				return nil
			}
		}
	})
	return levels, err
}
