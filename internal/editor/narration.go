package editor

import (
	"context"
	"crypto/sha256"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"

	"github.com/rechedev9/cliphub/internal/filecommit"
	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/mediafont"
	"github.com/rechedev9/cliphub/internal/narration"
	"github.com/rechedev9/cliphub/internal/recording"
)

const narrationLeadMS = 300

const musicBed = "[game][music]amix=inputs=2:duration=first:dropout_transition=0:normalize=0"

const narrationVoiceChain = "highpass=f=70,equalizer=f=120:t=q:w=1:g=3,equalizer=f=350:t=q:w=1.2:g=-2," +
	"equalizer=f=3200:t=q:w=1:g=4,equalizer=f=9000:t=h:w=0.7:g=2,acompressor=threshold=-20dB:ratio=4:attack=5:release=80:makeup=4"

func resolveNarration(cfg Config) (narration.Track, error) {
	n := narration.Track{Audio: cfg.NarrationAudio}
	var err error
	if cfg.NarrationPath != "" {
		n, err = narration.LoadTrack(cfg.NarrationPath)
		if err != nil {
			return narration.Track{}, err
		}
	}
	if n.Audio != "" {
		n.Audio, err = filepath.Abs(n.Audio)
		if err != nil {
			return narration.Track{}, fmt.Errorf("resolve narration audio: %w", err)
		}
	}
	return n, nil
}

func attachNarration(ctx context.Context, manifest *Manifest, n narration.Track, dryRun bool, ffmpeg, ffprobe string) error {
	for _, short := range manifest.Shorts {
		if isFullDemoNative(short.Preset, short.OutputFormat, len(short.Parts) > 0) {
			return fmt.Errorf("narration audio cannot override Full Demo")
		}
	}
	digest, err := mediaassets.FileDigest(ctx, n.Audio, 1<<30)
	if err != nil {
		return fmt.Errorf("read narration audio: %w", err)
	}
	if !dryRun {
		if ffprobe == "" {
			return fmt.Errorf("ffprobe is required to check narration audio")
		}
		track := recording.RecordingArtifact{Path: n.Audio}
		recording.ProbeArtifact(ctx, ffprobe, &track)
		if track.ProbeError != "" {
			return fmt.Errorf("probe narration audio: %s", track.ProbeError)
		}
		if track.Type != "audio" || track.DurationSeconds <= 0 || math.IsNaN(track.DurationSeconds) || math.IsInf(track.DurationSeconds, 0) {
			return fmt.Errorf("narration requires an audio file of known duration")
		}
		if n.DurationSeconds > 0 && math.Abs(n.DurationSeconds-track.DurationSeconds) > 0.001 {
			return fmt.Errorf("narration duration differs from the audio file")
		}
		n.DurationSeconds = track.DurationSeconds
	}
	need := narrationLeadMS/1000.0 + n.DurationSeconds
	for _, short := range manifest.Shorts {
		if duration := shortProgramDuration(short); duration <= 0 || need > duration+0.001 {
			return fmt.Errorf("narration needs %.3f s including its lead, Short %s has %.3f s", need, short.SegmentID, duration)
		}
	}
	for i := range manifest.Shorts {
		short := &manifest.Shorts[i]
		short.NarrationAudio, short.NarrationSHA256 = n.Audio, digest
		if len(n.Words) > 0 {
			if err := writeNarrationCaptions(short, n); err != nil {
				return fmt.Errorf("narration captions: %w", err)
			}
		}
		short.FFmpegCommand = BuildFFmpegCommand(ffmpeg, *short)
	}
	return nil
}

func shortProgramDuration(short ShortEdit) float64 {
	if len(short.Parts) == 0 {
		return short.DurationSeconds
	}
	fps := outputFPS(short)
	return shortDeliveryFrames(short, fps) / float64(fps)
}

func writeNarrationCaptions(short *ShortEdit, n narration.Track) error {
	width, height := outputDimensions(*short)
	script, err := narration.CaptionsASS(n, narration.CaptionFrame{
		Width: width, Height: height, Font: mediafont.FamilyName,
		StartSeconds: narrationLeadMS / 1000.0, VideoSeconds: shortProgramDuration(*short),
	})
	if err != nil {
		return err
	}
	fonts, err := mediafont.MaterializeHUD()
	if err != nil {
		return err
	}
	path := short.Output + ".narration.ass"
	attempt, cleanup, err := filecommit.Attempt(path)
	if err != nil {
		return err
	}
	defer cleanup()
	if err := os.WriteFile(attempt, []byte(script), 0600); err != nil {
		return err
	}
	if err := filecommit.Commit(attempt, path); err != nil {
		return err
	}
	short.NarrationASS, short.NarrationFontsDir = path, fonts
	short.NarrationSHA256 = fmt.Sprintf("%x", sha256.Sum256([]byte(short.NarrationSHA256+script)))
	return nil
}

func shortNormalizationFilter(short ShortEdit) string {
	filter := "loudnorm=I=-16:TP=-1.5:LRA=11"
	if short.NarrationAudio != "" {
		filter = "loudnorm=I=-14:TP=-1.5:LRA=9"
	}
	samples := int64(math.Round(shortProgramDuration(short) * 48000))
	if samples <= 0 {
		return filter
	}
	return filter + fmt.Sprintf(",aresample=48000,atrim=end_sample=%d,asetpts=N/SR/TB", samples)
}

func shortAudioOutput(short ShortEdit, bed string, narrationIndex int) string {
	if short.MusicPath != "" {
		bed += ","
	}
	bed += singleClipAudioWindow(short)
	if short.NarrationAudio == "" {
		if short.MusicPath != "" {
			bed += "aresample=48000,"
		}
		if short.AudioNormalize {
			return bed + shortNormalizationFilter(short) + "[a]"
		}
		if short.MusicPath != "" {
			return strings.TrimSuffix(bed, ",") + "[a]"
		}
		return bed + "anull[a]"
	}
	return bed + fmt.Sprintf("aresample=48000,aformat=channel_layouts=stereo[bed];"+
		"[%d:a:0]asetpts=PTS-STARTPTS,aresample=48000,%s,adelay=%d:all=1,aformat=channel_layouts=stereo,apad,asplit=2[voice][key];"+
		"[bed][key]sidechaincompress=threshold=0.03:ratio=8:attack=15:release=350[ducked];"+
		"[ducked][voice]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,%s[a]",
		narrationIndex, narrationVoiceChain, narrationLeadMS, shortNormalizationFilter(short))
}
