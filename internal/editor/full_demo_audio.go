package editor

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/recapplan"
)

// LoudnessMeasurement describes the decoded input of a measurement pass.
// Silent material has no finite integrated loudness; never serialize a fake
// LUFS value or an infinity as if normalization had succeeded.
type LoudnessMeasurement struct {
	Status         string   `json:"status"`
	IntegratedLUFS *float64 `json:"integrated_lufs"`
	TruePeakDBTP   *float64 `json:"true_peak_dbtp"`
	LRA            *float64 `json:"lra"`
	Threshold      *float64 `json:"threshold"`
	Offset         *float64 `json:"offset"`
}

type ProgramLoudnessEvidence struct {
	Policy          string                      `json:"policy"`
	Input           LoudnessMeasurement         `json:"input"`
	DecodedAAC      []LoudnessMeasurement       `json:"decoded_aac"`
	MasterTargets   []recapplan.LoudnessOptions `json:"master_targets"`
	FallbackMasters []ProgramAACFallbackMaster  `json:"fallback_masters,omitempty"`
	Status          string                      `json:"status"`
	// FinalMuxedAAC is measured from the actual muxed output after the passing
	// audio candidate is combined with the program video. It certifies the
	// delivered media, not only the intermediate audio-only candidate, and is
	// absent whenever a candidate, mux or final measurement failed.
	FinalMuxedAAC *LoudnessMeasurement `json:"final_muxed_aac,omitempty"`
}

func decimal(v float64) string { return strconv.FormatFloat(v, 'f', 6, 64) }

// loudnessFilter clamps at the one place a loudnorm target becomes an FFmpeg
// argument, so no retarget path can abort the render with an out-of-range value.
func loudnessFilter(target recapplan.LoudnessOptions) string {
	target = clampLoudnormTarget(target)
	return "loudnorm=I=" + decimal(target.TargetILUFS) + ":TP=" + decimal(target.TargetTPDBTP) + ":LRA=" + decimal(target.TargetLRA)
}

// silentPeakDBTP is the true peak below which a program or a decoded AAC with no
// gated loudness counts as silent; a team voice track with none is always silent.
const silentPeakDBTP = -60

func inaudiblePeak(value string) bool {
	if value == "-inf" {
		return true
	}
	peak, err := strconv.ParseFloat(value, 64)
	return err == nil && !math.IsNaN(peak) && peak < silentPeakDBTP
}

func loudnormMeasurementFields(output string) (map[string]string, error) {
	// FFmpeg writes diagnostics before its single trailing loudnorm JSON block.
	start, end := strings.LastIndex(output, "{"), strings.LastIndex(output, "}")
	if start < 0 || end < start || end-start > 16384 {
		return nil, fmt.Errorf("audio_loudness_failed: missing bounded loudnorm measurement")
	}
	var raw map[string]string
	if err := json.Unmarshal([]byte(output[start:end+1]), &raw); err != nil {
		return nil, fmt.Errorf("decode loudness measurement: %w", err)
	}
	return raw, nil
}

func parseLoudnessMeasurement(output string) (LoudnessMeasurement, error) {
	raw, err := loudnormMeasurementFields(output)
	if err != nil {
		return LoudnessMeasurement{}, err
	}
	if raw["input_i"] == "-inf" && inaudiblePeak(raw["input_tp"]) {
		return LoudnessMeasurement{Status: "silent"}, nil
	}
	return finiteLoudnessMeasurement(raw)
}

func parseVoiceLoudnessMeasurement(output string) (LoudnessMeasurement, error) {
	raw, err := loudnormMeasurementFields(output)
	if err != nil {
		return LoudnessMeasurement{}, err
	}
	if raw["input_i"] == "-inf" || raw["target_offset"] == "inf" {
		return LoudnessMeasurement{Status: "silent"}, nil
	}
	return finiteLoudnessMeasurement(raw)
}

func finiteLoudnessMeasurement(raw map[string]string) (LoudnessMeasurement, error) {
	var m LoudnessMeasurement
	for _, field := range []struct {
		key   string
		value **float64
	}{
		{"input_i", &m.IntegratedLUFS}, {"input_tp", &m.TruePeakDBTP}, {"input_lra", &m.LRA}, {"input_thresh", &m.Threshold}, {"target_offset", &m.Offset},
	} {
		number, err := strconv.ParseFloat(raw[field.key], 64)
		if err != nil || math.IsInf(number, 0) || math.IsNaN(number) {
			return m, fmt.Errorf("audio_loudness_failed: non-finite %s", field.key)
		}
		*field.value = &number
	}
	m.Status = "measured"
	return m, nil
}

func measureLoudness(ctx context.Context, ffmpeg, path string, target recapplan.LoudnessOptions, logPath string, duration float64, onFraction func(float64)) (LoudnessMeasurement, error) {
	return measureLoudnessWith(ctx, ffmpeg, path, target, logPath, duration, onFraction, parseLoudnessMeasurement)
}

func measureLoudnessWith(ctx context.Context, ffmpeg, path string, target recapplan.LoudnessOptions, logPath string, duration float64, onFraction func(float64), parse func(string) (LoudnessMeasurement, error)) (LoudnessMeasurement, error) {
	command := []string{ffmpeg, "-hide_banner", "-nostats", "-v", "info", "-i", path, "-map", "0:a:0", "-vn", "-af", loudnessFilter(target) + ":print_format=json", "-f", "null", "-"}
	output, err := runFFmpegOutputProgress(ctx, command, "Full Demo audio measurement", duration, onFraction)
	if logPath != "" {
		if writeErr := writeLogFile(logPath, output); writeErr != nil {
			return LoudnessMeasurement{}, writeErr
		}
	}
	if err != nil {
		return LoudnessMeasurement{}, err
	}
	return parse(output)
}

// fullDemoProgramInputLoudness returns the first program measurement. When the
// program-audio assembly already measured the same samples against the same
// target, its parsed measurement is reused and its output is written to the
// same evidence log, so no second decode of the whole program runs. Any other
// case (no fused measurement, an unparseable one, or a different target) runs
// the standalone measurement pass unchanged, including its timing span.
func fullDemoProgramInputLoudness(ctx context.Context, ffmpeg, input string, target recapplan.LoudnessOptions, logPath string, duration float64, onFraction func(float64), assembled fullDemoProgramAudio) (LoudnessMeasurement, error) {
	if !assembled.Measured || assembled.Target != target {
		return measureLoudness(fullDemoTimingStage(ctx, "audio_input_analysis", -1), ffmpeg, input, target, logPath, duration, onFraction)
	}
	if err := writeLogFile(logPath, assembled.Output); err != nil {
		return LoudnessMeasurement{}, err
	}
	if onFraction != nil {
		onFraction(1)
	}
	return assembled.Measurement, nil
}

func measuredLoudnessFilter(target recapplan.LoudnessOptions, measured LoudnessMeasurement) (string, error) {
	if measured.Status != "measured" || measured.IntegratedLUFS == nil || measured.TruePeakDBTP == nil || measured.LRA == nil || measured.Threshold == nil || measured.Offset == nil {
		return "", fmt.Errorf("audio_loudness_failed: finite first-pass measurement is required")
	}
	return measuredLoudnessFilterText(target, decimal(*measured.IntegratedLUFS), decimal(*measured.TruePeakDBTP), decimal(*measured.LRA), decimal(*measured.Threshold), decimal(*measured.Offset)), nil
}

// measuredLoudnessFilterText builds the second-pass loudnorm filter from the
// formatted first-pass values. The render lab passes placeholders for a
// measurement it has not taken.
func measuredLoudnessFilterText(target recapplan.LoudnessOptions, integrated, truePeak, lra, threshold, offset string) string {
	return loudnessFilter(target) + ":measured_I=" + integrated + ":measured_TP=" + truePeak + ":measured_LRA=" + lra + ":measured_thresh=" + threshold + ":offset=" + offset + ":linear=true:print_format=json"
}

// fullDemoProgramVideo resolves the committed program video for the final mux.
// Mastering only reads audio, so it may run while the video is still being
// encoded; it blocks here only once a candidate has already passed.
type fullDemoProgramVideo func(context.Context) (string, error)

func committedFullDemoProgramVideo(path string) fullDemoProgramVideo {
	return func(context.Context) (string, error) { return path, nil }
}

// masterFullDemoMeasuredProgram always remasters the lossless mixed program,
// never an already encoded AAC file. Each native candidate is an audio-only AAC
// MP4 so a failed master never copies the complete video; only a passing
// candidate is muxed once with the program video. The decoded AAC measurement
// owns acceptance, and three native attempts precede a bounded Windows AAC
// recovery. When the assembly already measured the program from the very same
// samples, that measurement replaces the first full decode of the program audio.
func masterFullDemoMeasuredProgram(ctx context.Context, ffmpeg, input string, video fullDemoProgramVideo, output, logDir string, target recapplan.LoudnessOptions, silentApproved bool, duration float64, progress fullDemoProgress, assembled fullDemoProgramAudio) (ProgramLoudnessEvidence, error) {
	fallbackProgress := progress.within(.65, 1)
	progress = progress.within(0, .65)
	e := ProgramLoudnessEvidence{Policy: target.PolicyVersion, DecodedAAC: []LoudnessMeasurement{}, MasterTargets: []recapplan.LoudnessOptions{}, Status: "unverified"}
	measurement, err := fullDemoProgramInputLoudness(ctx, ffmpeg, input, target, filepath.Join(logDir, "program-input-loudness.txt"), duration, progress.pass("Analizando audio final", 0, .08), assembled)
	if err != nil {
		return e, err
	}
	e.Input = measurement
	if measurement.Status == "silent" && !silentApproved {
		e.Status = "silent"
		return e, fmt.Errorf("audio_silent: the program has no measurable audio; approve a muted program or correct its sources")
	}
	// Once the first native master has failed, the recovery chain runs alongside
	// the remaining native masters instead of after them.
	var recovery *fullDemoAACRecoverySpeculation
	defer func() {
		if recovery != nil {
			recovery.discard()
		}
	}()
	attemptTarget := aacHeadroomTarget(target)
	masterSamples := int64(math.Round(duration * recapplan.SampleRate))
	for attempt := 0; attempt < 3; attempt++ {
		start := .08 + float64(attempt)*.25
		stage := fmt.Sprintf("Ajustando audio final (%d/3)", attempt+1)
		filter := "anull"
		if measurement.Status != "silent" {
			if attempt > 0 {
				measurement, err = measureLoudness(fullDemoTimingStage(ctx, "audio_input_analysis", attempt), ffmpeg, input, attemptTarget, filepath.Join(logDir, fmt.Sprintf("program-remaster-%d-input.txt", attempt)), duration, progress.pass(stage, start, start+.07))
				if err != nil {
					return e, err
				}
			}
			filter, err = measuredLoudnessFilter(attemptTarget, measurement)
			if err != nil {
				return e, err
			}
		}
		e.MasterTargets = append(e.MasterTargets, attemptTarget)
		candidate, candidateCleanup, err := fullDemoAudioCandidatePath(output)
		if err != nil {
			return e, err
		}
		command := fullDemoNativeCandidateCommand(ffmpeg, input, candidate, filter, masterSamples, duration)
		if err := runFFmpegWithOptionalLogAndProgress(fullDemoTimingStageVariant(ctx, "audio_candidate_encode", attempt, "aac", "native"), command, "Full Demo program master", filepath.Join(logDir, fmt.Sprintf("program-master-%d.txt", attempt)), duration, progress.pass(stage, start+.07, start+.16)); err != nil {
			candidateCleanup()
			return e, err
		}
		decoded, err := measureLoudness(fullDemoTimingStageVariant(ctx, "audio_candidate_analysis", attempt, "aac", "native"), ffmpeg, candidate, target, filepath.Join(logDir, fmt.Sprintf("decoded-aac-%d.txt", attempt)), duration, progress.pass(fmt.Sprintf("Comprobando audio final (%d/3)", attempt+1), start+.16, start+.25))
		if err != nil {
			candidateCleanup()
			return e, err
		}
		e.DecodedAAC = append(e.DecodedAAC, decoded)
		accepted, err := fullDemoDecodedAACAccepted(decoded, target, silentApproved)
		if err != nil {
			candidateCleanup()
			return e, err
		}
		if accepted {
			if recovery != nil {
				recovery.discard()
				recovery = nil
			}
			program, err := video(ctx)
			if err != nil {
				candidateCleanup()
				return e, err
			}
			result, err := deliverFullDemoAACCandidate(ctx, ffmpeg, program, candidate, output, logDir, target, silentApproved, duration, e, progress.pass("Publicando el audio final", .85, .99))
			candidateCleanup()
			return result, err
		}
		candidateCleanup()
		if recovery == nil {
			recovery = startFullDemoAACRecovery(ctx, ffmpeg, input, video, output, logDir, target, duration, e.Input)
		}
		next, retry := nextNativeMaster(attemptTarget, target, e.DecodedAAC)
		if !retry {
			break
		}
		attemptTarget = next
	}
	// Every path out of the loop has rejected at least one native master, so the
	// recovery chain is already running.
	fallbackProgress.report("Recuperando audio final", 0)
	result := recovery.wait()
	recovery = nil
	return finishFullDemoAACRecovery(ctx, ffmpeg, video, output, logDir, target, duration, e, result, fallbackProgress)
}

// loudnorm rejects targets outside these ranges, so retargeting must stay
// within them instead of failing the whole render with "Result too large".
const (
	loudnormMinILUFS  = -70.0
	loudnormMaxILUFS  = -5.0
	loudnormMinTPDBTP = -9.0
	loudnormMaxTPDBTP = 0.0
	loudnormMinLRA    = 1.0
	loudnormMaxLRA    = 50.0
)

func clampLoudnormTarget(target recapplan.LoudnessOptions) recapplan.LoudnessOptions {
	target.TargetILUFS = max(loudnormMinILUFS, min(loudnormMaxILUFS, target.TargetILUFS))
	target.TargetTPDBTP = max(loudnormMinTPDBTP, min(loudnormMaxTPDBTP, target.TargetTPDBTP))
	target.TargetLRA = max(loudnormMinLRA, min(loudnormMaxLRA, target.TargetLRA))
	return target
}

// aacHeadroomTarget reserves a small true-peak headroom for lossy AAC
// reconstruction; the first native master and every recovery master use it.
func aacHeadroomTarget(target recapplan.LoudnessOptions) recapplan.LoudnessOptions {
	target.TargetTPDBTP -= .3
	return clampLoudnormTarget(target)
}

// nextNativeMaster decides what follows a rejected native master: the next
// target, or false to hand over to AAC recovery. It hands over when loudnorm
// cannot be pushed any further (another master would repeat a failed target)
// and as soon as a retarget did not bring the decoded AAC closer to the
// acceptance window than the master before it. A program that loudnorm can
// only normalize in dynamic mode (measured LRA above the target, or not enough
// true-peak headroom for the linear gain) diverges under retargeting: a lower
// TP target tightens its limiter and lowers the integrated loudness instead of
// removing the AAC overshoot, so each further native master only delays
// recovery. decoded holds the rejected native masters in order, newest last.
func nextNativeMaster(current, target recapplan.LoudnessOptions, decoded []LoudnessMeasurement) (recapplan.LoudnessOptions, bool) {
	last := decoded[len(decoded)-1]
	if len(decoded) > 1 && fullDemoAACMissDB(last, target) >= fullDemoAACMissDB(decoded[len(decoded)-2], target) {
		return current, false
	}
	return nextMasterTarget(current, target, last)
}

// nextMasterTarget derives the next native master target from the decoded AAC
// measurement, clamped to loudnorm's accepted ranges. It reports false when the
// clamped target is identical to the current one, meaning no headroom remains.
func nextMasterTarget(current, target recapplan.LoudnessOptions, decoded LoudnessMeasurement) (recapplan.LoudnessOptions, bool) {
	next := current
	next.TargetILUFS += max(-1.0, min(1.0, target.TargetILUFS-*decoded.IntegratedLUFS))
	if *decoded.TruePeakDBTP > target.TargetTPDBTP {
		next.TargetTPDBTP -= *decoded.TruePeakDBTP - target.TargetTPDBTP + 0.2
	}
	next = clampLoudnormTarget(next)
	return next, next != current
}
