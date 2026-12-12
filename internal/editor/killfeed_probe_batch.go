package editor

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"image"
	"io"
	"math"
	"os/exec"
	"slices"
	"sort"
	"strings"

	"golang.org/x/image/bmp"
)

type killfeedMeasurement struct {
	rect image.Rectangle
	err  error
}

type killfeedWindowProbe func(input string, samples []float64, bounds image.Rectangle, yield func(float64, killfeedMeasurement) bool) error

type killfeedWindow struct {
	index       int
	input       string
	samples     []float64
	first, last float64
}

type killfeedGroup struct {
	input   string
	windows []killfeedWindow
	last    float64
}

func killfeedGroups(short *ShortEdit, results []killfeedProbeResult) []killfeedGroup {
	var windows []killfeedWindow
	for i, effect := range short.Effects {
		if effect.Type != EffectKillfeed {
			results[i] = killfeedProbeResult{keep: true, effect: effect}
			continue
		}
		input, samples := killfeedSampleTimes(short, effect)
		if input == "" || len(samples) == 0 {
			results[i] = measuredKillfeedEffect(short, effect, input, samples, nil)
			continue
		}
		windows = append(windows, killfeedWindow{i, input, samples, slices.Min(samples), slices.Max(samples)})
	}
	sort.SliceStable(windows, func(i, j int) bool {
		if windows[i].input == windows[j].input {
			return windows[i].first < windows[j].first
		}
		return windows[i].input < windows[j].input
	})
	var groups []killfeedGroup
	for _, window := range windows {
		n := len(groups)
		if n == 0 || groups[n-1].input != window.input || groups[n-1].last < window.first || len(groups[n-1].windows) >= 4 {
			groups = append(groups, killfeedGroup{input: window.input})
		}
		group := &groups[len(groups)-1]
		group.windows = append(group.windows, window)
		group.last = max(group.last, window.last)
	}
	return groups
}

func (group killfeedGroup) measure(short *ShortEdit, probe killfeedWindowProbe, results []killfeedProbeResult) {
	source := short.SourceArtifact
	var samples []float64
	for _, window := range group.windows {
		samples = append(samples, window.samples...)
	}
	for _, part := range short.Parts {
		if part.Input == group.input {
			source = part.SourceArtifact
			break
		}
	}
	slices.Sort(samples)
	samples = slices.Compact(samples)
	outcomes := make(map[float64]killfeedMeasurement, len(samples))
	err := probe(group.input, samples, image.Rect(0, 0, source.Width, source.Height), func(at float64, measurement killfeedMeasurement) bool {
		outcomes[at] = measurement
		for _, window := range group.windows {
			for _, sample := range window.samples {
				result, ok := outcomes[sample]
				if !ok {
					return true
				}
				if !result.rect.Empty() {
					break
				}
			}
		}
		return false
	})
	if err == nil {
		err = io.EOF
	}
	for _, at := range samples {
		if _, ok := outcomes[at]; !ok {
			outcomes[at] = killfeedMeasurement{err: err}
		}
	}
	for _, window := range group.windows {
		results[window.index] = measuredKillfeedEffect(short, short.Effects[window.index], group.input, window.samples, outcomes)
	}
}

func ffmpegFrameProbe(ctx context.Context, ffmpeg string) killfeedWindowProbe {
	return func(input string, samples []float64, bounds image.Rectangle, yield func(float64, killfeedMeasurement) bool) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if len(samples) == 1 {
			frame, err := decodeKillfeedFrameCommand(ctx, killfeedFrameProbeCommand(ffmpeg, input, samples[0]))
			if err != nil {
				return err
			}
			rect, _ := detectKillfeedHighlight(frame)
			yield(samples[0], killfeedMeasurement{rect: rect})
			return nil
		}
		command, crop := killfeedBatchCommand(ffmpeg, input, samples, bounds)
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		cmd := exec.CommandContext(ctx, command[0], command[1:]...)
		stdout, err := cmd.StdoutPipe()
		if err != nil {
			return err
		}
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		if err := cmd.Start(); err != nil {
			return err
		}
		reader := bufio.NewReader(stdout)
		var decodeErr error
		for i, at := range samples {
			frame, err := bmp.Decode(reader)
			if err != nil {
				decodeErr = err
				break
			}
			var rect image.Rectangle
			if crop.Empty() {
				rect, _ = detectKillfeedHighlight(frame)
			} else {
				rgba, ok := frame.(*image.RGBA)
				if !ok || rgba.Bounds().Size() != crop.Size() {
					decodeErr = fmt.Errorf("unexpected killfeed frame format %T %v", frame, frame.Bounds())
					break
				}
				rgba.Rect = crop
				rect, _ = detectKillfeedRegion(rgba, bounds)
			}
			if !yield(at, killfeedMeasurement{rect: rect}) && i+1 < len(samples) {
				cancel()
				_ = cmd.Wait()
				return nil
			}
		}
		_, _ = io.Copy(io.Discard, reader)
		if err := cmd.Wait(); err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return fmt.Errorf("extract killfeed samples: %w: %s", err, strings.TrimSpace(stderr.String()))
		}
		return decodeErr
	}
}

func killfeedBatchCommand(ffmpeg, input string, samples []float64, bounds image.Rectangle) ([]string, image.Rectangle) {
	seek := math.Floor(samples[0])
	var graph, labels strings.Builder
	graph.WriteString("[0:v:0]")
	var crop image.Rectangle
	if bounds.Dx() >= 64 && bounds.Dy() >= 64 && bounds.Dx()%2 == 0 && bounds.Dy()%2 == 0 {
		x := (bounds.Dx()*3/5 - killfeedBorderSearchRadius - 2) &^ 1
		bottom := (bounds.Dy()*3/10 + killfeedBorderSearchRadius + 3) &^ 1
		crop = image.Rect(x, 0, bounds.Dx(), bottom)
		fmt.Fprintf(&graph, "crop=%d:%d:%d:0,", crop.Dx(), crop.Dy(), x)
	}
	fmt.Fprintf(&graph, "split=%d", len(samples))
	for i := range samples {
		fmt.Fprintf(&graph, "[s%d]", i)
	}
	for i, at := range samples {
		fmt.Fprintf(&graph, ";[s%d]select='gte(t+0.0000001,%.3f)',trim=end_frame=1,setpts=PTS-STARTPTS[f%d]", i, at, i)
		fmt.Fprintf(&labels, "[f%d]", i)
	}
	fmt.Fprintf(&graph, ";%sconcat=n=%d:v=1:a=0,setpts=N[v]", labels.String(), len(samples))
	return []string{
		ffmpeg, "-v", "error", "-nostdin", "-copyts", "-start_at_zero",
		"-ss", fmt.Sprintf("%.3f", seek), "-t", fmt.Sprintf("%.3f", samples[len(samples)-1]-seek+1),
		"-i", input, "-filter_complex_threads", "1", "-filter_complex", graph.String(),
		"-map", "[v]", "-fps_mode", "passthrough", "-frames:v", fmt.Sprint(len(samples)),
		"-pix_fmt", "bgr24", "-c:v", "bmp", "-f", "image2pipe", "pipe:1",
	}, crop
}
