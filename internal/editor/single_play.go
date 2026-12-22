package editor

import (
	"fmt"
	"strings"

	"github.com/rechedev9/cliphub/internal/recording"
)

func withTeamComms(result recording.RecordingResult, short ShortEdit, voiceDir string) ShortEdit {
	tracks, tickrate := loadVoiceTracks(voiceDir)
	if len(tracks) == 0 && short.Overlays.Subtitles == nil {
		return short
	}
	for _, seg := range result.Plan.Segments {
		if seg.ID != short.SegmentID {
			continue
		}
		short.VoiceTracks, short.VoiceTickrate, short.Tickrate = tracks, tickrate, result.Plan.Tickrate
		short.CommsPart = &ShortPart{
			SegmentID:        seg.ID,
			TickStart:        seg.TickStart,
			TickEnd:          seg.TickEnd,
			CaptureTickStart: recording.EffectiveRecordStartTick(seg, result.Plan.Tickrate),
			CaptureTickEnd:   recording.EffectiveRecordEndTick(seg, result.Plan),
			DurationSeconds:  short.DurationSeconds,
		}
		break
	}
	return short
}

func commsParts(short ShortEdit) []ShortPart {
	if len(short.Parts) == 0 && short.CommsPart != nil {
		return []ShortPart{*short.CommsPart}
	}
	return short.Parts
}

func singleClipComms(short ShortEdit, bed string) string {
	if len(short.VoiceTracks) == 0 || short.CommsPart == nil {
		return bed
	}
	source := strings.TrimSuffix(bed+"aformat=channel_layouts=stereo,aresample=48000", ",")
	mix := voiceMixFilter(short, 0, *short.CommsPart, "game0", short.DurationSeconds)
	if mix == "" {
		return bed
	}
	return fmt.Sprintf("%s[game0];%s;[pav0]", source, mix)
}
