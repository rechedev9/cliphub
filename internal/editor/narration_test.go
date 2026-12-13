package editor

import (
	"context"
	"encoding/binary"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/recording"
)

func TestShortAudioNormalizesOnlyTheFinalMix(t *testing.T) {
	for _, compiled := range []bool{false, true} {
		for _, music := range []string{"", "music.wav"} {
			short := ShortEdit{
				Input: "source.mp4", Output: "short.mp4", Preset: PresetViral60Clean,
				DurationSeconds: 2, AudioNormalize: true, MusicPath: music,
				Effects: []Effect{{Type: EffectImage, Source: "brand-watermark", Path: "logo.png", EndSeconds: 1}},
			}
			if compiled {
				short.Parts = []ShortPart{{Input: "source.mp4", DurationSeconds: 2, TickStart: 64, TickEnd: 192}}
				short.VoiceTickrate, short.VoiceTracks = 64, []string{"comms.ogg"}
			}
			for _, narration := range []string{"", "narration.wav"} {
				short.NarrationAudio = narration
				args := BuildFFmpegCommand("ffmpeg", short)
				cmd := strings.Join(args, " ")
				if strings.Count(cmd, "loudnorm=") != 1 || strings.Count(cmd, "-c:a aac") != 1 || !strings.Contains(cmd, "-ar 48000 -ac 2") {
					t.Fatalf("want one stereo 48 kHz master: %s", cmd)
				}
				if !strings.Contains(cmd, ",aresample=48000,atrim=end_sample=96000,asetpts=N/SR/TB") {
					t.Fatalf("normalized audio must end at two seconds: %s", cmd)
				}
				if narration == "" {
					if !strings.Contains(cmd, "loudnorm=I=-16") || strings.Contains(cmd, "sidechaincompress") {
						t.Fatalf("unexpected non-narrated mix: %s", cmd)
					}
					continue
				}
				if compiled && !strings.Contains(cmd, "[pav0]") {
					t.Fatalf("comms missing: %s", cmd)
				}
				if music != "" && !strings.Contains(cmd, "[game][music]amix=") {
					t.Fatalf("music missing: %s", cmd)
				}
				index := 2
				if compiled {
					index++
				}
				if music != "" {
					index++
				}
				if slices.Index(args, narration) != slices.Index(args, "logo.png")+2 ||
					!strings.Contains(cmd, "["+strconv.Itoa(index)+":a:0]asetpts=") ||
					!strings.Contains(cmd, "adelay=300:all=1") || !strings.Contains(cmd, "[bed][key]sidechaincompress=") || !strings.Contains(cmd, "loudnorm=I=-14") {
					t.Fatalf("narration missing or pointed at a different input: %s", cmd)
				}
			}
		}
	}
}

func TestNarrationReuseTracksBytesAtSamePath(t *testing.T) {
	dir := t.TempDir()
	cfg := Config{RecordingResultPath: writeRecordingResultFixture(t, dir), OutputDir: filepath.Join(dir, "out"),
		NarrationAudio: filepath.Join(dir, "voice.wav"), DryRun: true, Limit: 1}
	build := func(content string) ShortResult {
		t.Helper()
		if err := os.WriteFile(cfg.NarrationAudio, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
		result, err := Run(t.Context(), cfg)
		if err != nil {
			t.Fatal(err)
		}
		return result.Shorts[0]
	}
	a, b := build("version A"), build("version B")
	if !slices.Equal(a.FFmpegCommand, b.FFmpegCommand) || !artifactProducerContractMatches(a, a, "video") ||
		artifactProducerContractMatches(a, b, "video") || artifactProducerContractMatches(a, b, "cover") {
		t.Fatal("narration content must invalidate reused output even when the path is unchanged")
	}
}

func TestNarrationCaptionChangesInvalidateCompiledShort(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "voice.wav"), []byte("same voice"), 0600); err != nil {
		t.Fatal(err)
	}
	cfg := Config{RecordingResultPath: writeRecordingResultFixture(t, dir), OutputDir: filepath.Join(dir, "out"),
		NarrationPath: filepath.Join(dir, "narration.json"), DryRun: true, CompileSegments: true}
	build := func(word string) ShortResult {
		t.Helper()
		data := `{"audio":"voice.wav","duration_seconds":0.6,"words":[{"text":"` + word + `","start":0.1,"end":0.5}]}`
		if err := os.WriteFile(cfg.NarrationPath, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		result, err := Run(t.Context(), cfg)
		if err != nil {
			t.Fatal(err)
		}
		short := result.Shorts[0]
		if args := strings.Join(short.FFmpegCommand, " "); strings.Count(args, ".narration.ass") != 1 || !strings.Contains(args, "[catv]") {
			t.Fatalf("captions must run once after concat: %s", args)
		}
		return short
	}
	a, b := build("Hola"), build("Adiós")
	if !slices.Equal(a.FFmpegCommand, b.FFmpegCommand) || artifactProducerContractMatches(a, b, "video") {
		t.Fatal("reused a video with changed captions")
	}
}

func TestNarrationAudioRenderedWithDelayedVoiceAndSilentTail(t *testing.T) {
	if testing.Short() {
		t.Skip("uses FFmpeg")
	}
	ffmpeg, ffprobe := ffmpegForEquivalence(t), fullDemoTestFFprobe(t)
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	dir := t.TempDir()
	input, duration := fullDemoAudioTestProgram(t, ctx, ffmpeg, dir, 72, "anullsrc=r=48000:cl=stereo", "160x90")
	cfg := Config{NarrationPath: filepath.Join(dir, "narration.json")}
	if _, err := runFFmpegOutput(ctx, []string{ffmpeg, "-v", "error", "-f", "lavfi", "-i", "sine=frequency=370:duration=0.45:sample_rate=24000", filepath.Join(dir, "voice.wav")}, "voice fixture"); err != nil {
		t.Fatal(err)
	}
	manifest := Manifest{Shorts: []ShortEdit{{Input: input, Output: filepath.Join(dir, "out.mp4"), Preset: PresetViral60Clean,
		DurationSeconds: 0.6, AudioNormalize: true, VideoPreset: "ultrafast", Threads: 2}}}
	if err := os.WriteFile(cfg.NarrationPath, []byte(`{"audio":"voice.wav","duration_seconds":0.45,"words":[{"text":"Voz","start":0,"end":0.45}]}`), 0600); err != nil {
		t.Fatal(err)
	}
	n, err := resolveNarration(cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err := attachNarration(ctx, &manifest, n, false, ffmpeg, ffprobe); err == nil || !strings.Contains(err.Error(), "narration needs") {
		t.Fatalf("shorter than voice plus lead: %v", err)
	}
	short := &manifest.Shorts[0]
	short.DurationSeconds = duration
	if err := attachNarration(ctx, &manifest, n, false, ffmpeg, ffprobe); err != nil {
		t.Fatal(err)
	}
	if err := runFFmpegAtomic(ctx, short.FFmpegCommand, "narrated Short", "", short.Output); err != nil {
		t.Fatal(err)
	}
	probe := recording.RecordingArtifact{Path: short.Output}
	recording.ProbeArtifact(ctx, ffprobe, &probe)
	if probe.AudioStreams != 1 || probe.SampleRate != 48000 || probe.Channels != 2 || probe.AudioCodec != "aac" || math.Abs(probe.AudioDurationSeconds-duration) > 0.025 {
		t.Fatalf("wrong AAC delivery: %+v", probe)
	}
	pcm, err := exec.CommandContext(ctx, ffmpeg, "-v", "error", "-i", short.Output, "-vn", "-ac", "1", "-f", "s16le", "-").Output()
	if err != nil {
		t.Fatal(err)
	}
	peak := func(fromMS, toMS int) float64 {
		var maxAbs float64
		for i := fromMS * 96; i < toMS*96; i += 2 {
			maxAbs = max(maxAbs, math.Abs(float64(int16(binary.LittleEndian.Uint16(pcm[i:])))))
		}
		return maxAbs
	}
	if len(pcm) < 1100*96 || peak(0, 250) > 50 || peak(350, 700) < 1000 || peak(850, 1100) > 50 {
		t.Fatal("expected a silent lead, audible narration and a silent tail")
	}
}

func TestNormalizedCompilationKeepsFractionalSecondTail(t *testing.T) {
	if testing.Short() {
		t.Skip("uses FFmpeg")
	}
	ffmpeg, ffprobe := ffmpegForEquivalence(t), fullDemoTestFFprobe(t)
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	dir := t.TempDir()
	input, duration := fullDemoAudioTestProgram(t, ctx, ffmpeg, dir, 476, "sine=r=48000", "160x90")
	short := ShortEdit{
		Output: filepath.Join(dir, "short.mp4"), Preset: PresetViral60Clean,
		AudioNormalize: true, VideoPreset: "ultrafast", Threads: 2,
		Parts: []ShortPart{{Input: input, DurationSeconds: duration}},
	}
	if err := runFFmpegAtomic(ctx, BuildFFmpegCommand(ffmpeg, short), "normalized Short", "", short.Output); err != nil {
		t.Fatal(err)
	}
	probe := recording.RecordingArtifact{Path: short.Output}
	recording.ProbeArtifact(ctx, ffprobe, &probe)
	if err := validateShortDelivery(short, probe, ffprobe); err != nil {
		t.Fatal(err)
	}
	if probe.FrameCount != 476 || math.Abs(probe.AudioDurationSeconds-duration) > 0.001 {
		t.Fatalf("expected 476 frames with matching audio, got %+v", probe)
	}
}

func TestShortAudioFollowsVideoAcrossShortAndLongCaptureTails(t *testing.T) {
	if testing.Short() {
		t.Skip("uses FFmpeg")
	}
	ffmpeg, ffprobe := ffmpegForEquivalence(t), fullDemoTestFFprobe(t)
	for _, seconds := range []string{"0.8", "1.5"} {
		cmd := []string{ffmpeg, "-v", "error", "-f", "lavfi", "-i", "sine=r=48000:d=" + seconds}
		cmd = appendAudioEncodeArgs(cmd, ShortEdit{DurationSeconds: 1.2, AudioNormalize: true})
		path := filepath.Join(t.TempDir(), "output.m4a")
		if _, err := runFFmpegOutput(t.Context(), append(cmd, path), "test clipped audio"); err != nil {
			t.Fatal(err)
		}
		probe := recording.RecordingArtifact{Path: path}
		recording.ProbeArtifact(t.Context(), ffprobe, &probe)
		if probe.SampleRate != 48000 || probe.Channels != 2 || math.Abs(probe.DurationSeconds-1.2) > 0.02 {
			t.Fatalf("capture %ss, expected 1.2 s stereo AAC at 48 kHz, got %+v", seconds, probe)
		}
	}
}
