package editor

import (
	"bytes"
	"os/exec"
	"strings"
	"testing"
)

func TestShortVelocityKeepsFastChainsAndReplaysAtOriginalTiming(t *testing.T) {
	s := ShortEdit{OutputFormat: OutputFormatShort9x16, KillEffect: KillEffectVelocity, ImpactSound: true, DurationSeconds: 3, OutputFPS: 60}
	chain := []KillCue{{TimeSeconds: 1}, {TimeSeconds: 1.15}}
	if f := velocityFilter(s, chain, 3); f != "" {
		t.Fatal(f)
	}
	if n := strings.Count(impactFilter(s, chain, 3), "between("); n != 1 {
		t.Fatalf("got %d hits", n)
	}
	play := ShortPart{DurationSeconds: 3, Kills: []KillCue{{TimeSeconds: 1}}}
	hook, replay := play, play
	hook.IsHook = true
	replay.Speed = 0.5
	s.Parts = []ShortPart{hook, play, replay}
	f := CompilationFilter(s)
	if strings.Count(f, "settb=AVTB") != 1 || strings.Count(f, "aeval=") != 1 || !strings.Contains(f, "setpts=PTS/0.500") {
		t.Fatal(f)
	}
	s.KillEffect, s.ImpactSound = KillEffectClean, false
	if f := CompilationFilter(s); strings.Contains(f, "settb=AVTB") || strings.Contains(f, "aeval=") {
		t.Fatal(f)
	}
}

func TestVelocityFramesAndImpactSamples(t *testing.T) {
	mediaTest(t)
	ff := ffmpegForEquivalence(t)
	s := ShortEdit{OutputFormat: OutputFormatShort9x16, KillEffect: KillEffectVelocity, ImpactSound: true, DurationSeconds: 2, OutputFPS: 60, Kills: []KillCue{{TimeSeconds: 1}}}
	render := func(src, flag, filter, format string) []byte {
		t.Helper()
		cmd := exec.Command(ff, "-v", "error", "-f", "lavfi", "-i", src, flag, filter, "-f", format, "-")
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		data, err := cmd.Output()
		if err != nil {
			t.Fatalf("%v %s", err, stderr.String())
		}
		return data
	}
	frames := render("nullsrc=s=16x16:d=2:r=120,format=gray,geq=lum=N", "-vf", velocityFilter(s, s.Kills, 2)+fpsFilter(s), "rawvideo")
	if len(frames) != 120*256 {
		t.Fatalf("got %d frames", len(frames)/256)
	}
	at := func(i int) int { return int(frames[i*256]) }
	if at(60) < 119 || at(60) > 121 || at(63)-at(57) > 8 || at(114)-at(108) != 12 {
		t.Fatalf("frame indices around kill %d %d %d, tail %d %d", at(57), at(60), at(63), at(108), at(114))
	}
	samples := render("anullsrc=r=48000:cl=stereo:d=2", "-af", impactFilter(s, s.Kills, 2), "s16le")
	const second = 48000 * 4
	silent := func(b []byte) bool { return bytes.Equal(b, make([]byte, len(b))) }
	if len(samples) != 2*second || !silent(samples[:second]) || silent(samples[second:second+1920]) || !silent(samples[second+second/4:]) {
		t.Fatalf("impact timing or stereo length %d", len(samples))
	}
}
