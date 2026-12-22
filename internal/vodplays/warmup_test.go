package vodplays

import (
	"context"
	"image"
	"image/draw"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

func readWarmupFixture(t *testing.T, name string) *image.Gray {
	t.Helper()
	f, err := os.Open(filepath.Join("testdata", name+".png"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	img, err := png.Decode(f)
	if err != nil {
		t.Fatal(err)
	}
	gray := image.NewGray(image.Rect(0, 0, warmupMoneyWidth, warmupFrameHeight))
	draw.Draw(gray, gray.Bounds(), img, image.Point{}, draw.Src)
	return gray
}

func TestIsWarmupFrameNeedsBothZerosAndTheFullMoney(t *testing.T) {
	warmup := readWarmupFixture(t, "warmup")
	if !isWarmupFrame(warmup.Pix) {
		t.Error("warmup frame not recognized")
	}
	for _, name := range []string{"warmup_first_round", "warmup_rich_team", "warmup_ten_thousand", "warmup_nine_for_six"} {
		if isWarmupFrame(readWarmupFixture(t, name).Pix) {
			t.Errorf("%s: a match frame taken for warmup", name)
		}
	}
	noMoney := image.NewGray(warmup.Rect)
	copy(noMoney.Pix[warmupMoneyWidth*warmupMoneyHeight:], warmup.Pix[warmupMoneyWidth*warmupMoneyHeight:])
	noScore := image.NewGray(warmup.Rect)
	copy(noScore.Pix, warmup.Pix[:warmupMoneyWidth*warmupMoneyHeight])
	if isWarmupFrame(noMoney.Pix) || isWarmupFrame(noScore.Pix) {
		t.Error("half of the signal must not be enough")
	}
}

func screenFromFixture(t *testing.T, dir, name string) string {
	t.Helper()
	fixture := readWarmupFixture(t, name)
	screen := image.NewGray(image.Rect(0, 0, 1920, 1080))
	draw.Draw(screen, image.Rect(0, 1080-warmupMoneyBottom, warmupMoneyWidth, 1080-warmupMoneyBottom+warmupMoneyHeight), fixture, image.Point{}, draw.Src)
	left := (1920 - warmupScoreWidth) / 2
	draw.Draw(screen, image.Rect(left, 0, left+warmupScoreWidth, warmupScoreHeight), fixture, image.Pt(0, warmupMoneyHeight), draw.Src)
	path := filepath.Join(dir, name+".png")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(f, screen); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestMarkWarmupMarksOnlyPlaysWhollyInWarmup(t *testing.T) {
	if testing.Short() {
		t.Skip("encodes video")
	}
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}
	dir := t.TempDir()
	warmup := screenFromFixture(t, dir, "warmup")
	match := screenFromFixture(t, dir, "warmup_first_round")
	for _, size := range []string{"1920:1080", "1280:720"} {
		source := filepath.Join(dir, size[:4]+".mp4")
		if err := runFFmpeg(context.Background(), ffmpeg, []string{
			"-v", "error", "-y",
			"-loop", "1", "-r", "30", "-t", "10", "-i", warmup,
			"-loop", "1", "-r", "30", "-t", "10", "-i", match,
			"-filter_complex", "[0][1]concat=n=2,scale=" + size + ",format=yuv420p",
			"-c:v", "libx264", "-preset", "ultrafast", source,
		}); err != nil {
			t.Fatal(err)
		}
		plays := []Play{
			{ID: "warmup kills", KillSeconds: []float64{3, 6}},
			{ID: "match kill", KillSeconds: []float64{15}},
			{ID: "warmup and match kills", KillSeconds: []float64{8, 14}},
			{ID: "warmup shout", Kind: VoiceKind, KillSeconds: []float64{}, VoiceSeconds: []float64{4}, Marked: true},
			{ID: "match shout", Kind: VoiceKind, KillSeconds: []float64{}, VoiceSeconds: []float64{16}, Marked: true},
			{ID: "shouts across the match start", Kind: VoiceKind, KillSeconds: []float64{}, VoiceSeconds: []float64{4}, EndSeconds: 17, Marked: true},
			{ID: "kill in the last frames", KillSeconds: []float64{19.8}},
			{ID: "past the end", KillSeconds: []float64{60}},
		}
		var shares []float64
		opts := WarmupOptions{FFmpeg: ffmpeg, Input: source, OnProgress: func(share float64) { shares = append(shares, share) }}
		if err := MarkWarmup(context.Background(), opts, plays); err == nil {
			t.Fatal("want an error for the play past the end")
		}
		if len(shares) != len(plays) || !slices.IsSorted(shares) || shares[len(shares)-1] != 1 {
			t.Errorf("progress = %v, want one rising step per play up to 1", shares)
		}
		for i, p := range plays {
			if want := p.ID == "past the end"; p.WarmupUnchecked != want {
				t.Errorf("%s at %s: unchecked = %v, want %v", plays[i].ID, size, p.WarmupUnchecked, want)
			}
		}
		for i, want := range []bool{true, false, false, true, false, false, false, false} {
			if plays[i].Warmup != want {
				t.Errorf("%s at %s: warmup = %v, want %v", plays[i].ID, size, plays[i].Warmup, want)
			}
		}
	}
}

func TestMarkWarmupKeepsPlaysItCannotRead(t *testing.T) {
	plays := []Play{{KillSeconds: []float64{3}}}
	err := MarkWarmup(context.Background(), WarmupOptions{FFmpeg: filepath.Join(t.TempDir(), "no-ffmpeg"), Input: "x.mp4"}, plays)
	if err == nil || plays[0].Warmup || !plays[0].WarmupUnchecked {
		t.Fatalf("err = %v, play = %+v; want an error and the play kept as unchecked", err, plays[0])
	}
}
