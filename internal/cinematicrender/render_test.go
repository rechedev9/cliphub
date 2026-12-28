package cinematicrender

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/recording"
)

func testPlan() cinematic.Plan {
	knots := func(values ...float64) []cinematic.CurveKnot {
		out := []cinematic.CurveKnot{}
		for i := 0; i < len(values); i += 2 {
			out = append(out, cinematic.CurveKnot{Frame: int(values[i]), Tick: values[i+1]})
		}
		return out
	}
	return cinematic.Plan{
		RulesVersion: cinematic.RulesVersion, TickRate: 64, BPM: 120, TotalFrames: 90,
		Options: cinematic.Options{Round: 3, Intensity: cinematic.IntensityStrong, Cards: true, Counter: true},
		Capture: cinematic.CaptureWindow{TickStart: 1000, TickEnd: 1200},
		Planos: []cinematic.Plano{
			{Camera: cinematic.CameraFrontal, FrameStart: 0, FrameEnd: 30, Curve: knots(0, 1000, 30, 1032)},
			{Camera: cinematic.CameraPOV, FrameStart: 30, FrameEnd: 90, Curve: knots(30, 1032, 60, 1064, 90, 1072)},
		},
		Accents: []cinematic.Accent{{Frame: 60, Count: 1}},
		Cards:   []cinematic.Card{{Kind: cinematic.CardOpening, FrameEnd: 40, Title: "player", Subtitle: "Ancient · Ronda 3"}},
		Music:   &cinematic.Music{SongID: "song", StartSeconds: 1},
	}
}

func TestCommandsEncodeOnlyTheFinalPassWithTheRequestedEncoder(t *testing.T) {
	codec := func(args []string) string {
		for i := 0; i+1 < len(args); i++ {
			if args[i] == "-c:v" {
				return args[i+1]
			}
		}
		return ""
	}
	for _, tc := range []struct {
		encoder string
		want    string
	}{
		{recording.EncoderNVENC, "h264_nvenc"},
		{recording.EncoderAMF, "h264_amf"},
		{"", "libx264"},
	} {
		commands, _, _, err := Commands(Request{
			Plan: testPlan(), Sources: Sources{POV: "pov.mp4", External: "external.mp4"}, Music: "song.wav", Out: "out.mp4", Encoder: tc.encoder,
		}, "work", "fonts")
		if err != nil {
			t.Fatal(err)
		}
		if len(commands) < 2 {
			t.Fatalf("encoder %q: commands = %d, want planos and the final pass", tc.encoder, len(commands))
		}
		for i, command := range commands[:len(commands)-1] {
			if got := codec(command.Args); got != "libx264" {
				t.Fatalf("encoder %q: plano %d codec = %q, want libx264", tc.encoder, i, got)
			}
		}
		if got := codec(commands[len(commands)-1].Args); got != tc.want {
			t.Fatalf("encoder %q: final codec = %q, want %q", tc.encoder, got, tc.want)
		}
	}
}

func TestExternalPlanoNeedsTheExternalPasada(t *testing.T) {
	_, _, _, err := Commands(Request{Plan: testPlan(), Sources: Sources{POV: "pov.mp4"}, Music: "song.wav", Out: "out.mp4"}, "work", "fonts")
	if !errors.Is(err, ErrNoExternal) {
		t.Fatalf("err = %v", err)
	}
}

func TestRenderKeepsThePlanLength(t *testing.T) {
	if testing.Short() {
		t.Skip("renders video")
	}
	ffmpeg, ffmpegErr := exec.LookPath("ffmpeg")
	ffprobe, ffprobeErr := exec.LookPath("ffprobe")
	if ffmpegErr != nil || ffprobeErr != nil {
		t.Skip("no ffmpeg")
	}
	dir := t.TempDir()
	run := func(args ...string) {
		if out, err := exec.Command(ffmpeg, append([]string{"-y", "-loglevel", "error"}, args...)...).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	}
	pasada, music := filepath.Join(dir, "pasada.mp4"), filepath.Join(dir, "music.wav")
	run("-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=120:duration=3.2", "-f", "lavfi", "-i", "sine=duration=3.2", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", pasada)
	run("-f", "lavfi", "-i", "sine=frequency=220:duration=4", music)
	t.Chdir(dir)
	for name, tc := range map[string]struct {
		preview *Range
		frames  string
		size    string
	}{
		"whole":   {nil, "90", "1920,1080"},
		"preview": {&Range{FirstFrame: 40, EndFrame: 70}, "30", "960,540"},
	} {
		out := name + ".mp4"
		err := Render(context.Background(), Request{Plan: testPlan(), Sources: Sources{POV: pasada, External: pasada}, Music: music, Out: out, FFmpeg: ffmpeg, FFprobe: ffprobe, Preview: tc.preview})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		probe, err := exec.Command(ffprobe, "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_read_frames", "-of", "csv=p=0", out).Output()
		if err != nil {
			t.Fatal(err)
		}
		if want := tc.size + "," + tc.frames; strings.TrimSpace(string(probe)) != want {
			t.Fatalf("%s video is %q, want %q", name, probe, want)
		}
	}
	commands, _, _, err := Commands(Request{Plan: testPlan(), Sources: Sources{POV: pasada, External: pasada}, Music: music, Out: "out.mp4"}, dir, "fonts")
	if err != nil {
		t.Fatal(err)
	}
	run(commands[0].Args[1:]...)
	heard, err := exec.Command(ffmpeg, "-loglevel", "error", "-i", filepath.Join(dir, "plano-000.mkv"), "-f", "s16le", "-ac", "2", "-").Output()
	if err != nil {
		t.Fatal(err)
	}
	if want := 30 * sampleRate / cinematic.OutputFPS * 4; len(heard) != want {
		t.Fatalf("an external plano of 30 frames has %d bytes of sound, want %d: a longer one delays every plano after it", len(heard), want)
	}
	short := testPlan()
	short.Capture.TickEnd += 640
	err = Render(context.Background(), Request{Plan: short, Sources: Sources{POV: pasada, External: pasada}, Music: music, Out: "short.mp4", FFmpeg: ffmpeg, FFprobe: ffprobe})
	if !errors.Is(err, ErrShortSource) {
		t.Fatalf("a pasada shorter than its capture: %v", err)
	}
}
