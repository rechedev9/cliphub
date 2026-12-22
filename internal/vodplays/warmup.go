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
	"runtime"
	"strconv"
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
	warmupSixLeft     = 30
	warmupSixRight    = 52
	warmupSixMatch    = 0.90
	warmupMaxWorkers  = 4
	warmupThreads     = 2
)

var (
	//go:embed warmup_money.png
	warmupMoneyPNG []byte
	//go:embed warmup_zero.png
	warmupZeroPNG []byte

	warmupTemplates = sync.OnceValue(func() warmupGlyphs {
		money := decodeTemplate(warmupMoneyPNG)
		six := image.Rect(warmupSixLeft, 0, warmupSixRight, money.Rect.Dy())
		zero := decodeTemplate(warmupZeroPNG)
		return warmupGlyphs{money: newGlyph(money, money.Rect), six: newGlyph(money, six), zero: newGlyph(zero, zero.Rect)}
	})
)

type warmupGlyphs struct{ money, six, zero glyph }

type glyph struct {
	w, h int
	pix  []float64
	norm float64
}

func decodeTemplate(data []byte) *image.Gray {
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		panic(fmt.Sprintf("decode embedded warmup template: %v", err))
	}
	gray := image.NewGray(image.Rect(0, 0, img.Bounds().Dx(), img.Bounds().Dy()))
	draw.Draw(gray, gray.Bounds(), img, img.Bounds().Min, draw.Src)
	return gray
}

func newGlyph(src *image.Gray, part image.Rectangle) glyph {
	g := glyph{w: part.Dx(), h: part.Dy()}
	pix := make([]byte, 0, g.w*g.h)
	for y := part.Min.Y; y < part.Max.Y; y++ {
		pix = append(pix, src.Pix[src.PixOffset(part.Min.X, y):][:g.w]...)
	}
	g.pix = make([]float64, len(pix))
	mean := 0.0
	for _, v := range pix {
		mean += float64(v)
	}
	mean /= float64(len(pix))
	for i, v := range pix {
		g.pix[i] = float64(v) - mean
		g.norm += g.pix[i] * g.pix[i]
	}
	g.norm = math.Sqrt(g.norm)
	return g
}

func (g glyph) matches(gray []byte, stride int, at image.Point, min float64) bool {
	sum, squares, dot := 0.0, 0.0, 0.0
	for row := 0; row < g.h; row++ {
		line := gray[(at.Y+row)*stride+at.X:][:g.w]
		for col, t := range g.pix[row*g.w:][:g.w] {
			v := float64(line[col])
			sum += v
			squares += v * v
			dot += v * t
		}
	}
	spread := squares - sum*sum/float64(len(g.pix))
	return spread > 0 && dot >= min*g.norm*math.Sqrt(spread)
}

func (g glyph) found(gray []byte, stride int, area image.Rectangle, accept func(image.Point) bool) bool {
	rows := len(gray) / stride
	for y := max(area.Min.Y, 0); y < area.Max.Y && y+g.h <= rows; y++ {
		for x := max(area.Min.X, 0); x < area.Max.X && x+g.w <= stride; x++ {
			if accept(image.Pt(x, y)) {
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
	score := frame[warmupMoneyWidth*warmupMoneyHeight : warmupMoneyWidth*warmupFrameHeight]
	for _, x := range []int{warmupScoreLeftX, warmupScoreRightX} {
		area := image.Rect(x-warmupSlack, warmupScoreY-warmupSlack, x+warmupSlack+1, warmupScoreY+warmupSlack+1)
		if !t.zero.found(score, warmupMoneyWidth, area, func(at image.Point) bool {
			return t.zero.matches(score, warmupMoneyWidth, at, warmupScoreMatch)
		}) {
			return false
		}
	}
	money := frame[:warmupMoneyWidth*warmupMoneyHeight]
	area := image.Rect(0, warmupMoneyY-warmupSlack, warmupMoneySlackX, warmupMoneyY+warmupSlack+1)
	return t.money.found(money, warmupMoneyWidth, area, func(at image.Point) bool {
		return t.money.matches(money, warmupMoneyWidth, at, warmupMoneyMatch) &&
			t.six.matches(money, warmupMoneyWidth, at.Add(image.Pt(warmupSixLeft, 0)), warmupSixMatch)
	})
}

type WarmupOptions struct {
	FFmpeg     string
	Input      string
	OnProgress func(share float64)
}

func MarkWarmup(ctx context.Context, opts WarmupOptions, plays []Play) error {
	var (
		wg    sync.WaitGroup
		mu    sync.Mutex
		first error
		done  int
	)
	free := make(chan struct{}, min(max(runtime.NumCPU()/4, 1), warmupMaxWorkers))
	for i := range plays {
		free <- struct{}{}
		wg.Add(1)
		go func(p *Play) {
			defer wg.Done()
			defer func() { <-free }()
			warmup, err := playInWarmup(ctx, opts, *p)
			p.Warmup, p.WarmupUnchecked = warmup, err != nil
			mu.Lock()
			defer mu.Unlock()
			if first == nil {
				first = err
			}
			done++
			if opts.OnProgress != nil {
				opts.OnProgress(float64(done) / float64(len(plays)))
			}
		}(&plays[i])
	}
	wg.Wait()
	return first
}

func playInWarmup(ctx context.Context, opts WarmupOptions, p Play) (bool, error) {
	moments := p.KillSeconds
	if len(moments) == 0 {
		moments = voiceMoments(p)
	}
	for _, at := range moments {
		warmup, err := momentInWarmup(ctx, opts, at)
		if err != nil || !warmup {
			return false, err
		}
	}
	return len(moments) > 0, nil
}

func voiceMoments(p Play) []float64 {
	if len(p.VoiceSeconds) == 0 {
		return nil
	}
	first := p.VoiceSeconds[0]
	last := max(p.VoiceSeconds[len(p.VoiceSeconds)-1], p.EndSeconds-voiceTailSeconds)
	return []float64{first, last}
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
	if stdout.Len() < size {
		return false, fmt.Errorf("ffmpeg warmup check of %s at %.3fs: read no frame", opts.Input, at)
	}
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
		"-threads", strconv.Itoa(warmupThreads),
		"-ss", fmt.Sprintf("%.3f", math.Max(0, at-1)), "-t", "3",
		"-i", input,
		"-map", "0:v:0", "-an", "-sn",
		"-vf", filter,
		"-f", "rawvideo", "pipe:1",
	}
}
