package vodplays

import (
	"bytes"
	"context"
	_ "embed"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"math"
	"os/exec"
	"strings"
	"sync"
)

const (
	warmupMoneyWidth  = 320
	warmupMoneyHeight = 60
	warmupScoreWidth  = 240
	warmupScoreHeight = 110
	warmupFrameHeight = warmupMoneyHeight + warmupScoreHeight
	warmupMoneyBottom = 76
	warmupMoneyY      = 18
	warmupMoneySlackX = warmupMoneyWidth
	warmupScoreY      = 42
	warmupScoreLeftX  = 80
	warmupScoreRightX = 135
	warmupSlack       = 3
	warmupMoneyMatch  = 0.85
	warmupScoreMatch  = 0.93
	warmupFrames      = 2
)

var (
	//go:embed warmup_money.png
	warmupMoneyPNG []byte
	//go:embed warmup_zero.png
	warmupZeroPNG []byte

	warmupTemplates = sync.OnceValue(func() [2]glyph {
		return [2]glyph{newGlyph(warmupMoneyPNG), newGlyph(warmupZeroPNG)}
	})
)

type glyph struct {
	w, h int
	pix  []float64
	norm float64
}

func newGlyph(data []byte) glyph {
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		panic(fmt.Sprintf("decode embedded warmup template: %v", err))
	}
	gray := image.NewGray(image.Rect(0, 0, img.Bounds().Dx(), img.Bounds().Dy()))
	draw.Draw(gray, gray.Bounds(), img, img.Bounds().Min, draw.Src)
	g := glyph{w: gray.Rect.Dx(), h: gray.Rect.Dy(), pix: make([]float64, len(gray.Pix))}
	mean := 0.0
	for _, v := range gray.Pix {
		mean += float64(v)
	}
	mean /= float64(len(gray.Pix))
	for i, v := range gray.Pix {
		g.pix[i] = float64(v) - mean
		g.norm += g.pix[i] * g.pix[i]
	}
	g.norm = math.Sqrt(g.norm)
	return g
}

func (g glyph) found(gray []byte, stride int, area image.Rectangle, min float64) bool {
	rows := len(gray) / stride
	for y := max(area.Min.Y, 0); y < area.Max.Y && y+g.h <= rows; y++ {
		for x := max(area.Min.X, 0); x < area.Max.X && x+g.w <= stride; x++ {
			sum, squares, dot := 0.0, 0.0, 0.0
			for row := 0; row < g.h; row++ {
				line := gray[(y+row)*stride+x:][:g.w]
				for col, t := range g.pix[row*g.w:][:g.w] {
					v := float64(line[col])
					sum += v
					squares += v * v
					dot += v * t
				}
			}
			spread := squares - sum*sum/float64(len(g.pix))
			if spread > 0 && dot >= min*g.norm*math.Sqrt(spread) {
				return true
			}
		}
	}
	return false
}

func isWarmupFrame(frame []byte) bool {
	if len(frame) < warmupMoneyWidth*warmupFrameHeight {
		return false
	}
	t := warmupTemplates()
	money, zero := t[0], t[1]
	score := frame[warmupMoneyWidth*warmupMoneyHeight : warmupMoneyWidth*warmupFrameHeight]
	for _, x := range []int{warmupScoreLeftX, warmupScoreRightX} {
		area := image.Rect(x-warmupSlack, warmupScoreY-warmupSlack, x+warmupSlack+1, warmupScoreY+warmupSlack+1)
		if !zero.found(score, warmupMoneyWidth, area, warmupScoreMatch) {
			return false
		}
	}
	area := image.Rect(0, warmupMoneyY-warmupSlack, warmupMoneySlackX, warmupMoneyY+warmupSlack+1)
	return money.found(frame[:warmupMoneyWidth*warmupMoneyHeight], warmupMoneyWidth, area, warmupMoneyMatch)
}

type WarmupOptions struct {
	FFmpeg string
	Input  string
}

func MarkWarmup(ctx context.Context, opts WarmupOptions, plays []Play) error {
	var first error
	for i := range plays {
		warmup, err := playInWarmup(ctx, opts, plays[i])
		if err != nil && first == nil {
			first = err
		}
		plays[i].Warmup = warmup
	}
	return first
}

func playInWarmup(ctx context.Context, opts WarmupOptions, p Play) (bool, error) {
	moments := p.KillSeconds
	if len(moments) == 0 {
		moments = p.VoiceSeconds
	}
	for _, at := range moments {
		warmup, err := momentInWarmup(ctx, opts, at)
		if err != nil || !warmup {
			return false, err
		}
	}
	return len(moments) > 0, nil
}

func momentInWarmup(ctx context.Context, opts WarmupOptions, at float64) (bool, error) {
	ffmpeg := opts.FFmpeg
	if ffmpeg == "" {
		ffmpeg = "ffmpeg"
	}
	cmd := exec.CommandContext(ctx, ffmpeg, warmupArgs(opts.Input, at)...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		return false, fmt.Errorf("ffmpeg warmup check of %s: %w: %s", opts.Input, err, strings.TrimSpace(stderr.String()))
	}
	const size = warmupMoneyWidth * warmupFrameHeight
	hits := 0
	for data := stdout.Bytes(); len(data) >= size; data = data[size:] {
		if isWarmupFrame(data[:size]) {
			hits++
		}
	}
	return hits >= warmupFrames, nil
}

func warmupArgs(input string, at float64) []string {
	filter := fmt.Sprintf("fps=1,scale=-2:1080,split[a][b];[a]crop=%d:%d:0:ih-%d[money];[b]crop=%d:%d:(iw-%d)/2:0,pad=%d:%d[score];[money][score]vstack,format=gray",
		warmupMoneyWidth, warmupMoneyHeight, warmupMoneyBottom,
		warmupScoreWidth, warmupScoreHeight, warmupScoreWidth, warmupMoneyWidth, warmupScoreHeight)
	return []string{
		"-hide_banner", "-nostdin", "-v", "error",
		"-ss", fmt.Sprintf("%.3f", math.Max(0, at-1)), "-t", "3",
		"-i", input,
		"-map", "0:v:0", "-an", "-sn",
		"-vf", filter,
		"-f", "rawvideo", "pipe:1",
	}
}
