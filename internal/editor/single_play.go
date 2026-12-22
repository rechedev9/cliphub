package editor

import (
	"slices"

	"github.com/rechedev9/cliphub/internal/recording"
)

func withMainPart(result recording.RecordingResult, short ShortEdit) ShortEdit {
	if len(short.Parts) > 0 {
		return short
	}
	main := ShortPart{
		SegmentID:       short.SegmentID,
		Input:           short.Input,
		SourceArtifact:  short.SourceArtifact,
		DurationSeconds: short.DurationSeconds,
		Kills:           slices.Clone(short.Kills),
		Player:          short.Player,
	}
	for _, seg := range result.Plan.Segments {
		if seg.ID == short.SegmentID {
			main.TickStart = seg.TickStart
			main.TickEnd = seg.TickEnd
			main.CaptureTickStart = recording.EffectiveRecordStartTick(seg, result.Plan.Tickrate)
			main.CaptureTickEnd = recording.EffectiveRecordEndTick(seg, result.Plan)
			break
		}
	}
	short.Parts = []ShortPart{main}
	short.Tickrate = result.Plan.Tickrate
	return short
}

func withTeamComms(result recording.RecordingResult, short ShortEdit, voiceDir string) ShortEdit {
	tracks, tickrate := loadVoiceTracks(voiceDir)
	if len(tracks) == 0 && short.Overlays.Subtitles == nil {
		return short
	}
	short = withMainPart(result, short)
	short.VoiceTracks, short.VoiceTickrate = tracks, tickrate
	return short
}

func isOnePlay(short ShortEdit) bool {
	return len(short.Parts) == 1 && short.Parts[0].SegmentID == short.SegmentID
}

func joinsNativeParts(short ShortEdit) bool {
	return isFullDemoNative(short.Preset, short.OutputFormat, len(short.Parts) > 0) && !isOnePlay(short)
}
