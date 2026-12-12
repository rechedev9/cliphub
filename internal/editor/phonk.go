package editor

import (
	"context"
	"fmt"
	"math"
	"slices"

	"github.com/rechedev9/cliphub/internal/rhythm"
)

type phonkTrack = rhythm.Analysis

type PhonkMix struct {
	MusicStartSeconds float64 `json:"music_start_seconds"`
	DropSeconds       float64 `json:"drop_seconds"`
}

func redlinePreset(preset string) bool {
	return preset == PresetRedline || cinemaPreset(preset)
}

func analyzePhonk(ctx context.Context, preset, path, ffmpeg string) (phonkTrack, error) {
	if (preset != PresetPhonkEdit && !redlinePreset(preset)) || path == "" {
		return phonkTrack{}, nil
	}
	return rhythm.AnalyzeFile(ctx, rhythm.Config{InputPath: path, FFmpegPath: ffmpeg, MinBPM: 90, MaxBPM: 180, MaxBeats: 1024, MaxOnsets: 128})
}

func finishShortManifest(m *Manifest, source effectsSource, opts ManifestOptions) error {
	for i := range m.Shorts {
		s := &m.Shorts[i]
		if (s.Preset == PresetPhonkEdit || redlinePreset(s.Preset)) && s.OutputFormat == OutputFormatShort9x16 {
			if cinemaPreset(s.Preset) && opts.cinemaProbe != nil && s.RhythmPath == "" && s.MusicPath != "" && len(s.Parts) > 1 && !s.Overlays.PlayBadges {
				s.cinemaMotion = opts.cinemaProbe(s.Parts)
			}
			preparePhonk(s, opts.phonk)
		}
	}
	return applyEffectsToManifest(m, source, opts.FFmpegPath, opts.KillfeedFrameProbe)
}

func preparePhonk(s *ShortEdit, a phonkTrack) {
	s.Phonk = &PhonkMix{}
	times := killTimes(s.Kills, s.DurationSeconds)
	if len(times) == 0 {
		return
	}
	drop := times[0]
	s.Phonk.DropSeconds = drop
	if s.RhythmPath != "" || s.MusicPath == "" {
		return
	}
	window := min(s.DurationSeconds, max(drop, a.DurationSeconds/2))
	best := 0.0
	for _, hit := range a.StrongOnsets {
		offset := hit.TimeSeconds - drop
		if offset < 0 || offset+window > a.DurationSeconds || hit.Strength <= best {
			continue
		}
		best = hit.Strength
		s.Phonk.MusicStartSeconds = offset
	}
	if best == 0 {
		for _, beat := range a.BeatTimesSeconds {
			if beat >= drop {
				s.Phonk.MusicStartSeconds = beat - drop
				break
			}
		}
	}
	if len(s.Parts) < 2 || s.Overlays.PlayBadges || (best == 0 && len(a.BeatTimesSeconds) == 0) {
		return
	}
	s.Parts = slices.Clone(s.Parts)
	s.Kills = slices.Clone(s.Kills)
	removed := 0.0
	for i := 1; i < len(s.Parts); i++ {
		prev, part := &s.Parts[i-1], &s.Parts[i]
		start := part.TimelineStartSeconds
		part.TimelineStartSeconds -= removed
		if prev.IsHook || part.IsHook || isVictimReplayPart(*prev) || isVictimReplayPart(*part) || prev.HoldAfterSeconds != 0 {
			continue
		}
		last, next := killTimes(prev.Kills, prev.DurationSeconds), killTimes(part.Kills, part.DurationSeconds)
		if len(last) == 0 || len(next) == 0 {
			continue
		}
		spare := min(1.05, prev.DurationSeconds-last[len(last)-1]-.45)
		target := s.Phonk.MusicStartSeconds + part.TimelineStartSeconds + next[0]
		trim := phonkTailTrim(a, target, spare, float64(outputFPS(*s)))
		if cinemaPreset(s.Preset) && len(s.cinemaMotion) == len(s.Parts) {
			trim = cinemaTrim(a, s.cinemaMotion[i-1], s.cinemaMotion[i], target, spare, float64(outputFPS(*s)), trim)
		}
		if trim <= 0 {
			continue
		}
		prev.DurationSeconds -= trim
		part.TimelineStartSeconds -= trim
		for k := range s.Kills {
			if s.Kills[k].TimeSeconds >= start-removed-.001 {
				s.Kills[k].TimeSeconds -= trim
			}
		}
		if s.CoverTimeSeconds >= start-removed {
			s.CoverTimeSeconds -= trim
		}
		removed += trim
	}
	s.DurationSeconds -= removed
}

func phonkTailTrim(a phonkTrack, target, spare, fps float64) float64 {
	if spare <= 0 {
		return 0
	}
	distance := func(t float64) float64 {
		delta := target - t
		if a.DurationSeconds > 0 && delta >= a.DurationSeconds {
			return math.Mod(delta, a.DurationSeconds)
		}
		return delta
	}
	trim, score := math.Inf(1), 0.0
	for _, hit := range a.StrongOnsets {
		delta := distance(hit.TimeSeconds)
		if delta >= 0 && delta <= spare && hit.Strength > score {
			trim, score = delta, hit.Strength
		}
	}
	if score == 0 {
		for _, beat := range a.BeatTimesSeconds {
			delta := distance(beat)
			if delta >= 0 && delta <= spare && delta < trim {
				trim = delta
			}
		}
	}
	if math.IsInf(trim, 1) {
		return 0
	}
	return min(math.Round(trim*fps), math.Floor(spare*fps)) / fps
}

func phonkGameFilter(s ShortEdit) string {
	if s.Phonk == nil || len(s.VoiceTracks) > 0 || s.ImpactSound || gameMixVolume(s) == 0 {
		return ""
	}
	return "acompressor=threshold=0.045:ratio=5:attack=1:release=100:makeup=6,"
}

func phonkMusicFilter(s ShortEdit) string {
	if s.Phonk == nil || s.Phonk.DropSeconds == 0 {
		return ""
	}
	if cinemaPreset(s.Preset) {
		return cinemaMusic(s)
	}
	window := fmt.Sprintf("lt(t,%.4f)", max(0, s.Phonk.DropSeconds-.035))
	if redlineLoop(s) {
		window += fmt.Sprintf("+gte(t,%.4f)", s.DurationSeconds-.36)
	}
	return fmt.Sprintf("atrim=start=%.6f,asetpts=PTS-STARTPTS,lowpass=f=680:enable='%s',", s.Phonk.MusicStartSeconds, window)
}
