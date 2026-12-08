package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/rechedev9/cliphub/internal/library"
)

func TestReplayVideoEndpointForwardsTitleNoteAndTeamSpeakSubtitles(t *testing.T) {
	env := newVideoTestEnv(t)
	ctx := context.Background()
	if _, err := env.repo.AddVoiceTracks(ctx, library.VoiceAdd{
		MatchID: env.match.ID,
		Sync:    library.VoiceSync{State: library.VoiceAuto, Method: library.VoiceMethodManual, OffsetMS: 0},
		Tracks: []library.VoiceTrack{
			{Track: 1, StoredKey: "ts-1.ogg", Label: "IGL", DurationMS: 5000},
		},
	}); err != nil {
		t.Fatal(err)
	}
	lines := []library.VoiceLine{
		{Track: 1, StartMS: 0, EndMS: 500, Text: "Vamos B"},
	}
	if err := env.repo.SetVoiceTranscript(ctx, library.VoiceTranscriptUpdate{
		MatchID:    env.match.ID,
		Transcript: library.VoiceTranscript{State: library.TranscriptReady},
		Lines:      &lines,
	}); err != nil {
		t.Fatal(err)
	}

	frame := testJPEG(t)
	status, _, body := env.post(videoSpec(map[string]any{
		"title":             "Mirage R1",
		"note":              "Fake en A y entrada B",
		"include_subtitles": true,
	}), [][]byte{frame, frame, frame})
	if status != http.StatusOK {
		t.Fatalf("POST = %d %s", status, body)
	}
	var res replayVideoResult
	if err := json.Unmarshal(body, &res); err != nil {
		t.Fatal(err)
	}
	if !res.Subtitles {
		t.Fatalf("expected subtitles=true in result, got %+v", res)
	}
	plan, _ := env.encoder.last()
	if plan.Title != "Mirage R1" || plan.Note != "Fake en A y entrada B" {
		t.Fatalf("plan title/note = %q / %q", plan.Title, plan.Note)
	}
	if len(plan.Subtitles) != 1 || plan.Subtitles[0].Text != "Vamos B" || plan.Subtitles[0].Speaker != "IGL" {
		t.Fatalf("plan subtitles = %+v", plan.Subtitles)
	}
	get := "/api/library/replay-videos/" + res.VideoID
	if rw := env.do(http.MethodGet, get, nil, ""); rw.Code != http.StatusOK {
		t.Fatalf("cleanup GET = %d", rw.Code)
	}
}
