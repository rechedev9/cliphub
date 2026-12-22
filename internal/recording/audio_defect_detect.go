package recording

import (
	"bufio"
	"bytes"
	"cmp"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os/exec"
	"slices"
)

const (
	AudioDefectGap   = "gap"
	AudioDefectClick = "click"

	audioChannels     = 2
	audioChunkSeconds = 10

	gapEnvelopeSeconds = 0.001
	gapMinWindows      = 4
	gapMaxWindows      = 500
	gapEdgeWindows     = 2
	gapMinEdgeRMS      = 0.01
	gapDropRatio       = 0.2

	clickBlockSeconds   = 0.01
	clickSideSeconds    = 0.005
	clickGuardSeconds   = 0.0005
	clickOrder          = 16
	clickMinStep        = 0.04
	clickMinResidual    = 0.05
	clickMinRatio       = 16.0
	clickFloorRMS       = 0.0005
	clickMergeSeconds   = 0.05
	clickGapHaloSeconds = 0.005
	clickFileEndSeconds = 0.03
)

type AudioDefect struct {
	Kind    string  `json:"kind"`
	Seconds float64 `json:"seconds"`
	Stage   string  `json:"stage,omitempty"`

	EndSeconds float64 `json:"-"`
}

type audioSpan struct {
	start int
	end   int
}

func DetectAudioDefects(ctx context.Context, ffmpegPath, path string) ([]AudioDefect, error) {
	var defects []AudioDefect
	err := decodeWAV(ctx, ffmpegPath, []string{"-i", path, "-map", "0:a:0"}, func(r io.Reader) error {
		var err error
		defects, err = scanWAV(r)
		return err
	})
	if err != nil {
		return nil, err
	}
	return defects, nil
}

func decodeWAV(ctx context.Context, ffmpegPath string, input []string, scan func(io.Reader) error) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	args := slices.Concat([]string{"-hide_banner", "-nostdin", "-v", "error"}, input,
		[]string{"-ac", fmt.Sprint(audioChannels), "-c:a", "pcm_s16le", "-f", "wav", "-"})
	cmd := exec.CommandContext(ctx, ffmpegPath, args...)
	var log bytes.Buffer
	cmd.Stderr = &log
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	scanErr := scan(bufio.NewReader(out))
	if scanErr != nil {
		cancel()
	}
	if err := cmd.Wait(); err != nil {
		return fmt.Errorf("ffmpeg audio decode: %w: %s", err, bytes.TrimSpace(log.Bytes()))
	}
	return scanErr
}

func readSamples(r io.Reader, raw []byte, window *[audioChannels][]float64) (bool, error) {
	n, err := io.ReadFull(r, raw)
	last := errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
	if err != nil && !last {
		return false, fmt.Errorf("read decoded audio: %w", err)
	}
	for i := 0; i+audioChannels*2 <= n; i += audioChannels * 2 {
		for c := range window {
			window[c] = append(window[c], float64(int16(binary.LittleEndian.Uint16(raw[i+c*2:])))/32768)
		}
	}
	return last, nil
}

func scanWAV(r io.Reader) ([]AudioDefect, error) {
	rate, err := readWAVHeader(r)
	if err != nil {
		return nil, err
	}
	chunk, margin := rate*audioChunkSeconds, rate
	raw := make([]byte, chunk*audioChannels*2)
	var window [audioChannels][]float64
	var defects []AudioDefect
	offset := 0
	for {
		last, err := readSamples(r, raw, &window)
		if err != nil {
			return nil, err
		}
		from := 0
		if offset > 0 {
			from = margin
		}
		to := len(window[0])
		if !last {
			to -= margin
		}
		for _, defect := range windowDefects(window, rate) {
			at := int(math.Round(defect.Seconds * float64(rate)))
			if at >= from && at < to {
				defect.Seconds += float64(offset) / float64(rate)
				defect.EndSeconds += float64(offset) / float64(rate)
				defects = append(defects, defect)
			}
		}
		if last {
			end := float64(offset+len(window[0])) / float64(rate)
			return slices.DeleteFunc(defects, func(defect AudioDefect) bool {
				return defect.Kind == AudioDefectClick && defect.Seconds > end-clickFileEndSeconds
			}), nil
		}
		drop := len(window[0]) - 2*margin
		for c := range window {
			window[c] = append(window[c][:0], window[c][drop:]...)
		}
		offset += drop
	}
}

func readWAVHeader(r io.Reader) (int, error) {
	var riff [12]byte
	if _, err := io.ReadFull(r, riff[:]); err != nil {
		return 0, fmt.Errorf("read decoded audio header: %w", err)
	}
	rate := 0
	for {
		var head [8]byte
		if _, err := io.ReadFull(r, head[:]); err != nil {
			return 0, fmt.Errorf("read decoded audio header: %w", err)
		}
		size := int64(binary.LittleEndian.Uint32(head[4:]))
		switch string(head[:4]) {
		case "data":
			if rate <= 0 {
				return 0, errors.New("decoded audio has no sample rate")
			}
			return rate, nil
		case "fmt ":
			var format [16]byte
			if _, err := io.ReadFull(r, format[:]); err != nil {
				return 0, fmt.Errorf("read decoded audio format: %w", err)
			}
			rate = int(binary.LittleEndian.Uint32(format[4:]))
			size -= int64(len(format))
		}
		if _, err := io.CopyN(io.Discard, r, size+size%2); err != nil {
			return 0, fmt.Errorf("skip decoded audio header: %w", err)
		}
	}
}

func windowDefects(window [audioChannels][]float64, rate int) []AudioDefect {
	gaps := findGaps(window, rate)
	var defects []AudioDefect
	for _, gap := range gaps {
		defects = append(defects, AudioDefect{Kind: AudioDefectGap, Seconds: float64(gap.start) / float64(rate), EndSeconds: float64(gap.end) / float64(rate)})
	}
	var clicks []int
	for c := range window {
		clicks = append(clicks, findClicks(window[c], rate)...)
	}
	slices.Sort(clicks)
	halo := int(clickGapHaloSeconds * float64(rate))
	merge := int(clickMergeSeconds * float64(rate))
	previous := -merge
	for _, at := range clicks {
		inGap := slices.ContainsFunc(gaps, func(g audioSpan) bool { return at >= g.start-halo && at <= g.end+halo })
		if !inGap && at-previous >= merge {
			defects = append(defects, AudioDefect{Kind: AudioDefectClick, Seconds: float64(at) / float64(rate), EndSeconds: float64(at) / float64(rate)})
			previous = at
		}
	}
	slices.SortFunc(defects, func(a, b AudioDefect) int { return cmp.Compare(a.Seconds, b.Seconds) })
	return defects
}

func envelope(window [audioChannels][]float64, rate int) []float64 {
	width := int(gapEnvelopeSeconds * float64(rate))
	if width == 0 {
		return nil
	}
	power := make([]float64, len(window[0])/width)
	for i := range power {
		var sum float64
		for c := range window {
			for _, v := range window[c][i*width : (i+1)*width] {
				sum += v * v
			}
		}
		power[i] = sum / float64(width*audioChannels)
	}
	return power
}

func findGaps(window [audioChannels][]float64, rate int) []audioSpan {
	width := int(gapEnvelopeSeconds * float64(rate))
	power := envelope(window, rate)
	edge := func(from int) float64 {
		var sum float64
		for _, p := range power[from : from+gapEdgeWindows] {
			sum += p
		}
		return math.Sqrt(sum / gapEdgeWindows)
	}
	var gaps []audioSpan
	for i := gapEdgeWindows; i < len(power); {
		before := edge(i - gapEdgeWindows)
		limit := before * gapDropRatio
		if before < gapMinEdgeRMS || math.Sqrt(power[i]) > limit {
			i++
			continue
		}
		end, loudest := i, 0.0
		for end < len(power) && math.Sqrt(power[end]) <= limit {
			loudest = max(loudest, math.Sqrt(power[end]))
			end++
		}
		if n := end - i; n >= gapMinWindows && n <= gapMaxWindows && end+gapEdgeWindows <= len(power) {
			if after := edge(end); after >= gapMinEdgeRMS && loudest <= after*gapDropRatio {
				gaps = append(gaps, audioSpan{start: i * width, end: end * width})
			}
		}
		i = end
	}
	return gaps
}

func findClicks(x []float64, rate int) []int {
	block := int(clickBlockSeconds * float64(rate))
	side := int(clickSideSeconds * float64(rate))
	guard := int(clickGuardSeconds*float64(rate)) + 1
	if block <= clickOrder {
		return nil
	}
	var clicks []int
	for start := 0; start < len(x); start += block {
		end := min(start+block, len(x))
		if !hasStep(x, start, end) {
			continue
		}
		filter := predictionFilter(x[max(0, start-block):min(len(x), start+2*block)])
		from := max(clickOrder, start-side-guard)
		to := min(len(x), end+side+guard)
		if to <= from {
			continue
		}
		residual := make([]float64, to-from)
		sums := make([]float64, len(residual)+1)
		for i := range residual {
			var v float64
			for k, a := range filter {
				v += a * x[from+i-k]
			}
			residual[i] = v
			sums[i+1] = sums[i] + v*v
		}
		rms := func(a, b int) float64 { return math.Sqrt(max(0, sums[b]-sums[a]) / float64(b-a)) }
		for at := start; at < end; at++ {
			i := at - from
			if i-guard-side < 0 || i+guard+side > len(residual) {
				continue
			}
			v := math.Abs(residual[i])
			if v <= clickMinResidual {
				continue
			}
			around := max(rms(i-guard-side, i-guard), rms(i+guard, i+guard+side), clickFloorRMS)
			if v/around > clickMinRatio {
				clicks = append(clicks, at)
			}
		}
	}
	return clicks
}

func hasStep(x []float64, start, end int) bool {
	for i := max(2, start); i < end; i++ {
		if math.Abs(x[i]-2*x[i-1]+x[i-2]) > clickMinStep {
			return true
		}
	}
	return false
}

func predictionFilter(x []float64) [clickOrder + 1]float64 {
	windowed := make([]float64, len(x))
	for i, v := range x {
		windowed[i] = v * (0.5 - 0.5*math.Cos(2*math.Pi*float64(i)/float64(len(x)-1)))
	}
	var r, a [clickOrder + 1]float64
	for k := range r {
		for i := k; i < len(windowed); i++ {
			r[k] += windowed[i] * windowed[i-k]
		}
	}
	a[0] = 1
	residual := r[0]*(1+1e-9) + 1e-12
	for order := 1; order <= clickOrder; order++ {
		acc := r[order]
		for j := 1; j < order; j++ {
			acc += a[j] * r[order-j]
		}
		k := -acc / residual
		next := a
		for j := 1; j < order; j++ {
			next[j] = a[j] + k*a[order-j]
		}
		next[order] = k
		a = next
		residual *= 1 - k*k
		if residual <= 0 {
			break
		}
	}
	return a
}
