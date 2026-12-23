package recording

import (
	"slices"
	"strings"
	"testing"
)

func TestCaptureHoldsTheFrameRateFromBeforeEachRecordStart(t *testing.T) {
	type step struct {
		pass, tick int
		command    string
	}
	round := func(id string, start, end int) RecordingSegment {
		return RecordingSegment{ID: id, TickStart: start, TickEnd: end}
	}
	for _, tc := range []struct {
		name     string
		segments []RecordingSegment
		fps      int
		want     []step
	}{
		{name: "half a second before the window", fps: 60, segments: []RecordingSegment{round("seg-001", 2000, 2400), round("seg-002", 9000, 9400)}, want: []step{{0, 1968, "host_framerate 60"}, {0, 2400, "host_framerate 0"}, {0, 8968, "host_framerate 60"}, {0, 9400, "host_framerate 0"}}},
		{name: "held across a short gap", fps: 120, segments: []RecordingSegment{round("seg-001", 2000, 2400), round("seg-002", 2410, 2800)}, want: []step{{0, 1968, "host_framerate 120"}, {0, 2800, "host_framerate 0"}}},
		{name: "held across windows that share a tick", fps: 60, segments: []RecordingSegment{round("seg-001", 2000, 2400), round("seg-002", 2400, 2800)}, want: []step{{0, 1968, "host_framerate 60"}, {0, 2800, "host_framerate 0"}}},
		{name: "a rewind takes its own lead", fps: 60, segments: []RecordingSegment{round("seg-001", 2000, 2700), {ID: "seg-001-victim", TickStart: 2308, TickEnd: 2532, POVSteamID64: "76561198000000002"}}, want: []step{{0, 1968, "host_framerate 60"}, {0, 2700, "host_framerate 0"}, {1, 2276, "host_framerate 60"}, {1, 2532, "host_framerate 0"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			plan := testPlan()
			plan.Tickrate = 64
			plan.Stream.FPS = tc.fps
			plan.Segments = tc.segments
			commands, _, _ := buildRuntimeSchedule(plan)
			var got []step
			for _, scheduled := range commands {
				for _, command := range scheduled.Commands {
					if strings.HasPrefix(command, "host_framerate ") {
						got = append(got, step{scheduled.Pass, scheduled.Tick, command})
					}
				}
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("frame rate steps %v, want %v", got, tc.want)
			}
		})
	}
}
