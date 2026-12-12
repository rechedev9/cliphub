package streamclips

import (
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/recording"
)

func TestStreamEncodeUsesSelectedHardwareAndLosslessJoinedAudio(t *testing.T) {
	plan := DefaultEditPlan()
	clip := ClipRange{ID: "part", EndSeconds: 2}
	plan.Clips = []ClipRange{clip}
	for _, tc := range []struct {
		encoder, settings string
	}{
		{recording.EncoderNVENC, "-c:v h264_nvenc -preset p4 -rc vbr -b:v 0 -cq 22"},
		{recording.EncoderAMF, "-c:v h264_amf -quality balanced -rc cqp -qp_i 18 -qp_p 18"},
		{"", "-c:v libx264 -preset slow -crf 18"},
	} {
		in := FFmpegInputs{SourcePath: "s.mp4", OutputPath: "p.mp4", VideoEncoder: tc.encoder, SourceHasAudio: true}
		for _, joined := range []bool{false, true} {
			in.JoinedPart = joined
			args, err := BuildFFmpegArgs(in, plan, clip)
			if err != nil {
				t.Fatal(err)
			}
			command := strings.Join(args, " ")
			if !strings.Contains(command, tc.settings) || !strings.Contains(command, "-ar 48000") {
				t.Fatalf("encoder=%q joined=%v: %s", tc.encoder, joined, command)
			}
			if joined {
				if !strings.Contains(command, "-c:a alac") || strings.Contains(command, "-movflags") || strings.Contains(command, "-c:a aac") {
					t.Fatalf("joined part %s", command)
				}
			} else if !strings.Contains(command, "-c:a aac -b:a 192k") || !strings.Contains(command, "-movflags +faststart") {
				t.Fatalf("standalone clip %s", command)
			}
		}
	}
}

func TestGroupDurationUsesEncodedFrames(t *testing.T) {
	clip := ClipRange{EndSeconds: .508}
	output := PlanOutput{Clips: []ClipRange{clip}}
	if got := output.DurationSeconds(); got != .508 {
		t.Fatalf("standalone clip duration = %v", got)
	}
	for range 19 {
		output.Clips = append(output.Clips, clip)
	}
	if got := NewVideoEntry(output, "joined.mp4").DurationSeconds; got != 10 {
		t.Fatalf("20 clips of 30 frames should be 10 seconds, got %v", got)
	}
}

func TestStreamGroupMusicUsesSameFrameClockAsAudioTrim(t *testing.T) {
	plan := DefaultEditPlan()
	plan.Clips = []ClipRange{{ID: "a", EndSeconds: 1.021}, {ID: "b", StartSeconds: 3, EndSeconds: 4}}
	plan.Groups = []ClipGroup{{ID: "group", ClipIDs: []string{"a", "b"}}}
	args, err := BuildFFmpegArgs(FFmpegInputs{SourcePath: "s.mp4", OutputPath: "p.mp4", SourceHasAudio: true, JoinedPart: true}, plan, plan.Clips[0])
	if err != nil {
		t.Fatal(err)
	}
	graph := strings.Join(args, " ")
	offset := plan.Placements()["b"].MusicOffsetSeconds
	if !strings.Contains(graph, "trim=end_frame=61,") || !strings.Contains(graph, "atrim=end_sample=48800,") || offset != 61.0/60 {
		t.Fatalf("offset=%v, graph=%s", offset, graph)
	}
}
