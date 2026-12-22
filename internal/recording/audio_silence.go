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
	editEdgeSeconds    = 0.03
	musicClickSeconds  = 0.01
	musicLeadWindows   = 50
	musicMinAudibleRMS = 0.003
	musicTailSeconds   = 1
	musicDecodeRate    = "48000"
)

type MusicBed struct {
	Path   string
	Filter string
}

func (d AudioDefect) MadeBySilence(start, end float64) bool {
	if d.Kind == AudioDefectClick {
		return d.AtCut(start) || d.AtCut(end)
	}
	return d.Seconds >= start-editEdgeSeconds && d.EndSeconds <= end+editEdgeSeconds
}

func (d AudioDefect) AtCut(seconds float64) bool {
	return d.Kind == AudioDefectClick && math.Abs(d.Seconds-seconds) <= editEdgeSeconds
}

func DropMusicDefects(ctx context.Context, ffmpegPath string, bed MusicBed, defects []AudioDefect) ([]AudioDefect, error) {
	if len(defects) == 0 {
		return defects, nil
	}
	last := 0.0
	for _, defect := range defects {
		last = max(last, defect.EndSeconds)
	}
	args := []string{"-stream_loop", "-1", "-i", bed.Path, "-map", "0:a:0", "-af", cmp.Or(bed.Filter, "anull"),
		"-ar", musicDecodeRate, "-t", fmt.Sprintf("%.3f", last+musicTailSeconds)}
	var levels []float64
	if err := decodeWAV(ctx, ffmpegPath, args, func(r io.Reader) (err error) {
		levels, err = audioLevels(r)
		return err
	}); err != nil {
		return defects, err
	}
	var own []AudioDefect
	if err := decodeWAV(ctx, ffmpegPath, args, func(r io.Reader) (err error) {
		own, err = scanWAV(r)
		return err
	}); err != nil {
		return defects, err
	}
	return slices.DeleteFunc(slices.Clone(defects), func(defect AudioDefect) bool {
		if defect.Kind == AudioDefectGap {
			return wentSilent(levels, defect)
		}
		return slices.ContainsFunc(own, func(o AudioDefect) bool {
			return o.Kind == AudioDefectClick && math.Abs(o.Seconds-defect.Seconds) <= musicClickSeconds
		})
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

func audioLevels(r io.Reader) ([]float64, error) {
	rate, err := readWAVHeader(r)
	if err != nil {
		return nil, err
	}
	var levels []float64
	raw := make([]byte, rate*audioChannels*2)
	for {
		var second [audioChannels][]float64
		last, err := readSamples(r, raw, &second)
		if err != nil {
			return nil, err
		}
		for _, power := range envelope(second, rate) {
			levels = append(levels, math.Sqrt(power))
		}
		if last {
			return levels, nil
		}
	}
}
