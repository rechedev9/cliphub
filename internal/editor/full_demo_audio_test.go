package editor

import (
	"context"
	"encoding/json"
	"errors"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/recapplan"
)

func TestFullDemoLoudnessMeasurements(t *testing.T) {
	for _, tc := range []struct {
		name, body, status string
		invalid            bool
	}{
		{"finite", `{"input_i":"-21.50","input_tp":"-5.0","input_lra":"2.1","input_thresh":"-33","target_offset":"0.03"}`, "measured", false},
		{"silence", `{"input_i":"-inf","input_tp":"-inf","input_lra":"0","input_thresh":"-70","target_offset":"inf"}`, "silent", false},
		{"missing peak", `{"input_i":"-20"}`, "", true},
		{"inaudible residue", `{"input_i":"-inf","input_tp":"-69.55","input_lra":"0.00","input_thresh":"-70.00","target_offset":"inf"}`, "silent", false},
		{"infinite non-silence", `{"input_i":"-inf","input_tp":"-3"}`, "", true},
		{"NaN", `{"input_i":"NaN","input_tp":"-3"}`, "", true},
		{"no measurement", "decoder error", "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			measurement, err := parseLoudnessMeasurement("FFmpeg diagnostics\n" + tc.body)
			if (err != nil) != tc.invalid {
				t.Fatalf("measurement error: %v", err)
			}
			if !tc.invalid && measurement.Status != tc.status {
				t.Fatalf("status: %s", measurement.Status)
			}
			if _, err := json.Marshal(measurement); err != nil {
				t.Fatalf("measurement is not durable JSON: %v", err)
			}
		})
	}
}

func TestFullDemoVoiceLoudnessWithoutGatedLoudnessIsSilent(t *testing.T) {
	ungated := `{"input_i":"-inf","input_tp":"-51.05","input_lra":"0.00","input_thresh":"-70.00","target_offset":"inf"}`
	for _, tc := range []struct {
		name, body, status string
		invalid            bool
	}{
		{"finite", `{"input_i":"-21.50","input_tp":"-5.0","input_lra":"2.1","input_thresh":"-33","target_offset":"0.03"}`, "measured", false},
		{"ungated with an audible click", ungated, "silent", false},
		{"ungated with a loud peak", `{"input_i":"-inf","input_tp":"-3"}`, "silent", false},
		{"too quiet for the normalizer to reach the target", `{"input_i":"-66.75","input_tp":"-49.76","input_lra":"0.00","input_thresh":"-76.75","output_i":"-inf","target_offset":"inf"}`, "silent", false},
		{"NaN", `{"input_i":"NaN","input_tp":"-3"}`, "", true},
		{"no measurement", "decoder error", "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			measurement, err := parseVoiceLoudnessMeasurement("FFmpeg diagnostics\n" + tc.body)
			if (err != nil) != tc.invalid {
				t.Fatalf("measurement error: %v", err)
			}
			if !tc.invalid && measurement.Status != tc.status {
				t.Fatalf("status: %s", measurement.Status)
			}
		})
	}
	if _, err := parseLoudnessMeasurement("FFmpeg diagnostics\n" + ungated); err == nil {
		t.Fatal("an ungated program with an audible peak must stay a mastering failure")
	}
}

func fullDemoTestFFmpeg(t *testing.T) string {
	t.Helper()
	path, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Fatal("FFmpeg is required for the Full Demo media canary:", err)
	}
	return path
}

// These short generated files prove FFmpeg mastering, not CS2/HLAE capture.
func TestFullDemoMasterDecodedAAC(t *testing.T) {
	mediaTest(t)
	ffmpeg := fullDemoTestFFmpeg(t)
	for _, tc := range []struct {
		name, audio               string
		silentApproved, wantError bool
		wantStatus                string
	}{
		{"steady program", "sine=frequency=440:duration=4:sample_rate=48000", false, false, "verified-decoded-aac"},
		{"transients", "aevalsrc=0.25*sin(2*PI*440*t)+0.55*sin(2*PI*2311*t)*lt(mod(t\\,1)\\,0.03):s=48000:d=4", false, false, "verified-decoded-aac"},
		{"approved mute", "anullsrc=r=48000:cl=stereo:d=4", true, false, "silent-approved"},
		{"unexpected silence", "anullsrc=r=48000:cl=stereo:d=4", false, true, "silent"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
			defer cancel()
			dir := t.TempDir()
			input, output := filepath.Join(dir, "program.nut"), filepath.Join(dir, "final.mp4")
			command := []string{ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=navy:s=160x90:r=60:d=4", "-f", "lavfi", "-i", tc.audio, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "ultrafast", "-bf", "0", "-c:a", "pcm_f32le", "-ac", "2", "-t", "4", input}
			if _, err := runFFmpegOutput(ctx, command, "generate mastering canary"); err != nil {
				t.Fatal(err)
			}
			evidence, err := masterFullDemoProgram(ctx, ffmpeg, input, output, filepath.Join(dir, "logs"), recapplan.DefaultOptions().Audio.Loudness, tc.silentApproved, 4, nil)
			if (err != nil) != tc.wantError {
				t.Fatalf("master: %v; evidence: %+v", err, evidence)
			}
			if evidence.Status != tc.wantStatus {
				t.Fatalf("status: %s", evidence.Status)
			}
			if len(evidence.FallbackMasters) != 0 {
				t.Fatalf("previously passing canary used recovery: %+v", evidence.FallbackMasters)
			}
			if !tc.wantError {
				if _, err := runFFmpegOutput(ctx, []string{ffmpeg, "-v", "error", "-xerror", "-i", output, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"}, "decode delivered AAC/video"); err != nil {
					t.Fatal(err)
				}
			}
			if root := os.Getenv("FULL_DEMO_EVIDENCE_DIR"); root != "" {
				path := filepath.Join(root, strings.ReplaceAll(tc.name, " ", "-")+"-loudness.json")
				if err := os.MkdirAll(root, 0700); err != nil {
					t.Fatal(err)
				}
				b, err := json.MarshalIndent(evidence, "", "  ")
				if err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, b, 0600); err != nil {
					t.Fatal(err)
				}
			}
		})
	}
}

func TestFullDemoAACRecoveryProbePicksAnEncoderThatOpens(t *testing.T) {
	mediaTest(t)
	ffmpeg := fullDemoTestFFmpeg(t)
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	for _, tc := range []struct {
		name  string
		ctx   context.Context
		probe aacRecoveryProbe
		want  string
	}{
		{"encoder opens", context.Background(), aacRecoveryProbe{ffmpeg: ffmpeg, encoder: "pcm_s16le"}, "pcm_s16le"},
		// Listed by -encoders but refuses to open, as aac_mf does without mfplat.dll.
		{"listed but does not open", context.Background(), aacRecoveryProbe{ffmpeg: ffmpeg, encoder: "libx264"}, nativeAAC},
		{"not built into ffmpeg", context.Background(), aacRecoveryProbe{ffmpeg: ffmpeg, encoder: "aac_mf_absent"}, nativeAAC},
		{"ffmpeg missing", context.Background(), aacRecoveryProbe{ffmpeg: filepath.Join(t.TempDir(), "missing-ffmpeg.exe"), encoder: mediaFoundationAAC}, nativeAAC},
		{"render cancelled", cancelled, aacRecoveryProbe{ffmpeg: ffmpeg, encoder: "pcm_s16le"}, nativeAAC},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.probe.pick(tc.ctx); got != tc.want {
				t.Fatalf("encoder = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestFullDemoAACRecoveryStopsOnCancelledRender(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	result := runFullDemoAACRecoveryAttempts(ctx, fullDemoAACRecoveryOptions{ffmpeg: "ffmpeg", encoder: nativeAAC})
	if !errors.Is(result.err, context.Canceled) || len(result.attempts) != 0 || result.candidate != "" {
		t.Fatalf("cancelled recovery ran or accepted audio: %+v", result)
	}
}

func TestFullDemoAACRecoveryKeepsDecodedAcceptance(t *testing.T) {
	mediaTest(t)
	ffmpeg := fullDemoTestFFmpeg(t)
	ffprobe := fullDemoTestFFprobe(t)
	const frames = fullDemoAudioTestFrames
	target := recapplan.DefaultOptions().Audio.Loudness
	for _, tc := range []struct {
		name    string
		encoder string
		want    string
	}{
		{name: "probed encoder"},
		{name: "native aac", encoder: "aac", want: "aac"},
		// Passed the probe, then fails on the real program: native aac takes over.
		{name: "encoder fails on the program", encoder: "libx264", want: "aac"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			defer cancel()
			dir := t.TempDir()
			// Not a loudnorm analysis window nor an AAC packet boundary; delivery
			// verification needs the real 1080p program geometry.
			input, duration := fullDemoAudioTestProgram(t, ctx, ffmpeg, dir, frames, fullDemoAudioTestTransient, "1920x1080")
			output := filepath.Join(dir, "final.mp4")
			logDir := filepath.Join(dir, "logs")
			first, err := measureLoudness(ctx, ffmpeg, input, target, "", duration, nil)
			if err != nil {
				t.Fatal(err)
			}
			var last float64
			progress := func(_ string, fraction float64) {
				if fraction < last || fraction >= 1 {
					t.Errorf("invalid recovery progress: %f after %f", fraction, last)
				}
				last = fraction
			}
			var result fullDemoAACRecoveryResult
			if tc.encoder == "" {
				result = runFullDemoAACRecovery(ctx, ffmpeg, input, output, logDir, target, duration, first, progress)
			} else {
				result = runFullDemoAACRecoveryAttempts(ctx, fullDemoAACRecoveryOptions{
					ffmpeg: ffmpeg, input: input, output: output, logDir: logDir,
					target: target, duration: duration, first: first, encoder: tc.encoder, progress: progress,
				})
			}
			evidence, err := finishFullDemoAACRecovery(ctx, ffmpeg, committedFullDemoProgramVideo(input), output, logDir, target, duration, ProgramLoudnessEvidence{Policy: target.PolicyVersion, Input: first, MasterTargets: []recapplan.LoudnessOptions{}, DecodedAAC: []LoudnessMeasurement{}, Status: "unverified"}, result, progress)
			if err != nil {
				t.Fatalf("recovery: %v; evidence: %+v", err, evidence)
			}
			assertRecoveredAAC(t, evidence, target)
			if tc.want != "" {
				for _, master := range evidence.FallbackMasters {
					if master.Encoder != tc.want {
						t.Fatalf("fallback encoder = %q, want %q", master.Encoder, tc.want)
					}
				}
			}
			if evidence.FinalMuxedAAC == nil {
				t.Fatal("recovery did not certify the final muxed AAC")
			}
			if _, err := verifyFullDemoDelivery(ctx, ffmpeg, ffprobe, output, frames, nil); err != nil {
				t.Fatal("recovered AAC broke delivery:", err)
			}
			if got := fullDemoTestVideoHash(t, ctx, ffmpeg, output); got != fullDemoTestVideoHash(t, ctx, ffmpeg, input) {
				t.Fatalf("recovery changed the copied video: %s", got)
			}
			if got := fullDemoTestVideoFrames(t, ctx, ffprobe, output); got != frames {
				t.Fatalf("recovery output has %d frames, want %d", got, frames)
			}
			packets := fullDemoTestAudioPackets(t, ctx, ffprobe, output)
			if _, end := fullDemoTestPacketClock(t, packets, "recovered"); end != int64(frames)*recapplan.SampleRate/recapplan.OutputFPS {
				t.Fatalf("AAC packet padding escaped the approved timeline: reaches sample %d", end)
			}
			for i, packet := range packets {
				if packet.Duration > 1024 {
					t.Fatalf("recovered AAC packet %d is longer than one access unit: %+v", i, packet)
				}
			}
			if final := packets[len(packets)-1]; final.Duration >= 1024 {
				t.Fatalf("recovered audio did not exercise a short final packet: %+v", final)
			}
			fullDemoTestNoTemporaryAudioFiles(t, dir)
		})
	}
}

func TestFullDemoAACRecoveryCorrectionIsBounded(t *testing.T) {
	target := recapplan.DefaultOptions().Audio.Loudness
	m := ProgramAACFallbackMaster{Encoder: "aac_mf", GainDB: 3, CeilingDBFS: -5}
	low, high := -30.0, 10.0
	decoded := LoudnessMeasurement{IntegratedLUFS: &low, TruePeakDBTP: &high}
	for range 20 {
		m = m.corrected(decoded, target)
	}
	if m.GainDB != aacRecoveryMaxGainDB || m.CeilingDBFS != target.TargetTPDBTP-8 {
		t.Fatalf("unbounded correction: %+v", m)
	}
	decoded.IntegratedLUFS = &high
	for range 20 {
		m = m.corrected(decoded, target)
	}
	if m.GainDB != aacRecoveryMinGainDB {
		t.Fatalf("unbounded attenuation: %+v", m)
	}
}

func TestFullDemoAACRecoveryLiftsALimiterThatHoldsAQuietProgramDown(t *testing.T) {
	target := recapplan.DefaultOptions().Audio.Loudness
	first := initialAACRecoveryMaster(target, "aac_mf")
	lufs, peak := -18.45, -4.87
	next := first.corrected(LoudnessMeasurement{Status: "measured", IntegratedLUFS: &lufs, TruePeakDBTP: &peak}, target)
	if gain := first.GainDB + target.TargetILUFS - lufs; math.Abs(next.GainDB-gain) > 1e-9 {
		t.Fatalf("gain = %.2f, want the whole shortfall added: %.2f", next.GainDB, gain)
	}
	if ceiling := first.CeilingDBFS + aacHeadroomTarget(target).TargetTPDBTP - peak; math.Abs(next.CeilingDBFS-ceiling) > 1e-9 {
		t.Fatalf("ceiling = %.2f dBFS, want it lifted by the decoded peak's headroom to %.2f", next.CeilingDBFS, ceiling)
	}
}

func TestFullDemoAACRecoveryScalesACandidateThatFitsStraightToTheTarget(t *testing.T) {
	target := recapplan.DefaultOptions().Audio.Loudness
	for _, tc := range []struct{ lufs, peak float64 }{
		{-15.32, -4.00}, {-11.49, -4.95}, {-11.50, -4.97}, {-11.00, -4.96},
	} {
		first := initialAACRecoveryMaster(target, "aac_mf")
		next := first.corrected(LoudnessMeasurement{Status: "measured", IntegratedLUFS: &tc.lufs, TruePeakDBTP: &tc.peak}, target)
		shift := target.TargetILUFS - tc.lufs
		if math.Abs(next.GainDB-first.GainDB-shift) > 1e-9 || math.Abs(next.CeilingDBFS-first.CeilingDBFS-shift) > 1e-9 {
			t.Fatalf("%.2f LUFS / %.2f dBTP: %+v, want gain and ceiling moved by %.2f dB from %+v", tc.lufs, tc.peak, next, shift, first)
		}
	}
}

func TestFullDemoAACRecoveryConvergesOnLoudBurstsAndSharpPeaks(t *testing.T) {
	mediaTest(t)
	ffmpeg := fullDemoTestFFmpeg(t)
	target := recapplan.DefaultOptions().Audio.Loudness
	const duration = 120.0
	for _, tc := range []struct{ name, audio string }{
		{"loud bursts", `0.005*sin(2*PI*330*t)+gte(mod(t\,30)\,22)*lt(mod(t\,2)\,0.5)*0.17*sin(2*PI*800*t)`},
		{"sharp peaks", `0.02*sin(2*PI*250*t)+lt(mod(t\,2)\,0.2)*0.9*sin(2*PI*120*t)*exp(-30*mod(t\,2))`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
			defer cancel()
			dir := t.TempDir()
			input := filepath.Join(dir, "program.nut")
			command := []string{ffmpeg, "-y", "-v", "error", "-f", "lavfi", "-i", "aevalsrc=" + tc.audio + ":s=48000:d=" + decimal(duration), "-c:a", "pcm_f32le", "-ac", "2", input}
			if _, err := runFFmpegOutput(ctx, command, "generate recovery program"); err != nil {
				t.Fatal(err)
			}
			first, err := measureLoudness(ctx, ffmpeg, input, target, "", duration, nil)
			if err != nil {
				t.Fatal(err)
			}
			result := runFullDemoAACRecoveryAttempts(ctx, fullDemoAACRecoveryOptions{
				ffmpeg: ffmpeg, input: input, output: filepath.Join(dir, "final.mp4"), logDir: filepath.Join(dir, "logs"),
				target: target, duration: duration, first: first, encoder: nativeAAC,
			})
			defer result.release()
			if result.err != nil || result.candidate == "" {
				t.Fatalf("recovery accepted no candidate: %v; attempts: %+v", result.err, result.attempts)
			}
		})
	}
}

func TestFullDemoAACRecoveryDeliversAProgramItsLimiterHeldQuiet(t *testing.T) {
	mediaTest(t)
	const audio = `aevalsrc=0.03*sin(2*PI*250*t)+gte(mod(t\,30)\,20)*0.98*sin(2*PI*120*t)*pow(sin(2*PI*5*t)\,60)+gte(mod(t\,30)\,10)*lt(mod(t\,30)\,20)*0.06*sin(2*PI*330*t):s=48000`
	ffmpeg := fullDemoTestFFmpeg(t)
	target := recapplan.DefaultOptions().Audio.Loudness
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	dir := t.TempDir()
	input, duration := fullDemoAudioTestProgram(t, ctx, ffmpeg, dir, fullDemoAudioTestFrames, audio, "1920x1080")
	evidence, err := masterFullDemoProgram(ctx, ffmpeg, input, filepath.Join(dir, "final.mp4"), filepath.Join(dir, "logs"), target, false, duration, nil)
	if err != nil {
		t.Fatalf("master: %v; evidence: %+v", err, evidence)
	}
	assertRecoveredAAC(t, evidence, target)
	last := evidence.FallbackMasters[len(evidence.FallbackMasters)-1]
	if last.CeilingDBFS <= evidence.FallbackMasters[0].CeilingDBFS {
		t.Fatalf("recovery never lifted its limiter: %+v", evidence.FallbackMasters)
	}
}

// Regression for a 14-minute Windows program whose native AAC masters kept
// overshooting the true-peak target until the retargeting loop asked loudnorm
// for TP=-10.18, outside its [-9, 0] range, failing the render at 81 %.
func TestFullDemoMasterRetargetStaysWithinLoudnormRange(t *testing.T) {
	target := recapplan.DefaultOptions().Audio.Loudness
	current := aacHeadroomTarget(target)
	lufs, peak := target.TargetILUFS, 2.99
	decoded := LoudnessMeasurement{Status: "measured", IntegratedLUFS: &lufs, TruePeakDBTP: &peak}
	var changed bool
	for i := range 5 {
		current, changed = nextMasterTarget(current, target, decoded)
		if current.TargetTPDBTP < loudnormMinTPDBTP || current.TargetTPDBTP > loudnormMaxTPDBTP {
			t.Fatalf("attempt %d produced an out-of-range loudnorm target: %+v", i, current)
		}
		if !changed {
			if i == 0 {
				t.Fatal("first retarget must still have headroom")
			}
			break
		}
	}
	if changed {
		t.Fatalf("retargeting never reported exhausted headroom: %+v", current)
	}
	if current.TargetTPDBTP != loudnormMinTPDBTP {
		t.Fatalf("expected the true-peak floor once exhausted: %+v", current)
	}
	if current.PolicyVersion != target.PolicyVersion || current.TargetLRA != target.TargetLRA {
		t.Fatalf("retargeting altered unrelated policy fields: %+v", current)
	}

	quiet, inRange := -80.0, target.TargetTPDBTP-1
	current = target
	for range 80 {
		current, _ = nextMasterTarget(current, target, LoudnessMeasurement{Status: "measured", IntegratedLUFS: &quiet, TruePeakDBTP: &inRange})
	}
	if current.TargetILUFS != loudnormMaxILUFS || current.TargetTPDBTP != target.TargetTPDBTP {
		t.Fatalf("integrated loudness escaped the loudnorm range: %+v", current)
	}
}

func TestFullDemoAACRecoveryMissingFFmpegDoesNotAcceptFailedAudio(t *testing.T) {
	dir := t.TempDir()
	low, peak, lra, threshold, offset := -19.81, -.26, 4.2, -30.0, 0.0
	failed := ProgramLoudnessEvidence{
		Status:     "unverified",
		Input:      LoudnessMeasurement{Status: "measured", IntegratedLUFS: &low, TruePeakDBTP: &peak, LRA: &lra, Threshold: &threshold, Offset: &offset},
		DecodedAAC: []LoudnessMeasurement{{Status: "measured", IntegratedLUFS: &low, TruePeakDBTP: &peak}},
	}
	evidence, err := recoverFullDemoAAC(context.Background(), filepath.Join(dir, "missing-ffmpeg.exe"), "input.nut", committedFullDemoProgramVideo("input.nut"), "output.mp4", dir, recapplan.DefaultOptions().Audio.Loudness, 4, failed, nil)
	if err == nil || !strings.Contains(err.Error(), "audio_loudness_failed:") || evidence.Status != "unverified" || len(evidence.FallbackMasters) != 1 || evidence.FallbackMasters[0].Encoder != "aac" {
		t.Fatalf("missing FFmpeg bypassed failure or lost evidence: %+v, %v", evidence, err)
	}
	if len(evidence.DecodedAAC) != 1 {
		t.Fatalf("failed audio measurement lost: %+v", evidence.DecodedAAC)
	}
	kept := evidence.DecodedAAC[0]
	if kept.IntegratedLUFS == nil || *kept.IntegratedLUFS != low || kept.TruePeakDBTP == nil || *kept.TruePeakDBTP != peak {
		t.Fatalf("failed audio measurement changed: %+v", evidence.DecodedAAC)
	}
}

func assertRecoveredAAC(t *testing.T, evidence ProgramLoudnessEvidence, target recapplan.LoudnessOptions) {
	t.Helper()
	if evidence.Status != "verified-decoded-aac" || len(evidence.FallbackMasters) < 1 || len(evidence.FallbackMasters) > 3 || len(evidence.DecodedAAC) == 0 {
		t.Fatalf("missing bounded recovery evidence: %+v", evidence)
	}
	last := evidence.DecodedAAC[len(evidence.DecodedAAC)-1]
	if last.IntegratedLUFS == nil || last.TruePeakDBTP == nil || math.Abs(*last.IntegratedLUFS-target.TargetILUFS) > .5 || *last.TruePeakDBTP > target.TargetTPDBTP {
		t.Fatalf("recovery bypassed decoded acceptance: %+v", last)
	}
}

// An opt-in lossless A/V reproduction keeps private game/comms audio out of
// the repository while exercising the complete native-failure/recovery path.
func TestFullDemoAACRecoverySavedProgram(t *testing.T) {
	input := os.Getenv("FULL_DEMO_MASTER_REGRESSION_INPUT")
	if input == "" {
		t.Skip("set FULL_DEMO_MASTER_REGRESSION_INPUT to a lossless failing A/V program")
	}
	ffmpeg := fullDemoTestFFmpeg(t)
	ffprobe, err := exec.LookPath("ffprobe")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	probe, err := runFFmpegOutput(ctx, []string{ffprobe, "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "default=nw=1:nk=1", input}, "regression frame clock")
	if err != nil {
		t.Fatal(err)
	}
	frames, err := strconv.ParseInt(strings.TrimSpace(probe), 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	duration := float64(frames) / recapplan.OutputFPS
	dir := t.TempDir()
	output := filepath.Join(dir, "final.mp4")
	target := recapplan.DefaultOptions().Audio.Loudness
	evidence, err := masterFullDemoProgram(ctx, ffmpeg, input, output, filepath.Join(dir, "logs"), target, false, duration, nil)
	if err != nil {
		t.Fatalf("master: %v; evidence: %+v", err, evidence)
	}
	assertRecoveredAAC(t, evidence, target)
	if len(evidence.MasterTargets) == len(evidence.FallbackMasters) {
		t.Fatal("regression did not reproduce a native master failure")
	}
	var videoHash string
	for i, path := range []string{input, output} {
		digest, err := runFFmpegOutput(ctx, []string{ffmpeg, "-v", "error", "-i", path, "-map", "0:v:0", "-f", "hash", "-hash", "sha256", "-"}, "regression decoded video hash")
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			videoHash = digest
		} else if digest != videoHash {
			t.Fatal("audio recovery changed the video")
		}
	}
	probe, err = runFFmpegOutput(ctx, []string{ffprobe, "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration", "-of", "default=nw=1:nk=1", output}, "recovered audio duration")
	if err != nil {
		t.Fatal(err)
	}
	gotDuration, err := strconv.ParseFloat(strings.TrimSpace(probe), 64)
	if err != nil || math.Abs(gotDuration-duration) > 1.0/60 {
		t.Fatalf("audio duration changed: %s versus %f", probe, duration)
	}
	if root := os.Getenv("FULL_DEMO_EVIDENCE_DIR"); root != "" {
		if err := os.MkdirAll(root, 0700); err != nil {
			t.Fatal(err)
		}
		body, err := json.MarshalIndent(evidence, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, "saved-program-recovery.json"), body, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
