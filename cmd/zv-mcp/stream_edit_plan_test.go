package main

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

func TestGetStreamEditPlanReportsMomentsAndCrops(t *testing.T) {
	f := &fakeStream{planClips: `[{"id":"mine","start_seconds":95,"end_seconds":105,"title":"Mío‮","edit":{"speed":1.5,"text_overlays":[{"text":"GG","position_y":0.2}]}}]`}
	cs := f.connect(t)
	var out streamPlanOut
	callTool(t, cs, "get_stream_edit_plan", map[string]any{"id": testStreamID}, &out)
	if out.UpdatedAt != "2026-11-06T10:00:00Z" || out.FaceCropReviewed || out.SourceSeconds != 3600 || out.Music.Key != "song-7" {
		t.Fatalf("got %+v", out)
	}
	if len(out.Clips) != 1 || out.Clips[0].Title != "Mío" || out.Clips[0].Edit == nil || out.Clips[0].Edit.Speed != 1.5 || out.Clips[0].Edit.TextOverlays[0].Text != "GG" {
		t.Errorf("clips %+v", out.Clips)
	}
}

func TestEditStreamPlanReframesGameWithoutChangingFaceOrMoments(t *testing.T) {
	f := &fakeStream{planClips: `[{"id":"mine","start_seconds":95,"end_seconds":105}]`}
	cs := f.connect(t)
	var out streamPlanOut
	crop := cropOut{X: 0.6, Width: 0.32, Height: 1}
	callTool(t, cs, "edit_stream_plan", map[string]any{
		"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z", "gameplay_crop": crop,
	}, &out)
	if out.GameplayCrop == nil || *out.GameplayCrop != crop || out.FaceCropReviewed || string(f.savedPlan["clips"]) != f.planClips {
		t.Fatalf("plan after reframing: %+v", out)
	}
	for _, invalid := range []cropOut{{}, {X: -1, Width: 1, Height: 1}, {X: 0.8, Width: 0.3, Height: 1}, {Y: 0.3, Width: 1, Height: 0.8}} {
		if _, err := applyStreamPlanEdit(nil, editStreamPlanIn{GameplayCrop: &invalid}); err == nil {
			t.Fatalf("accepted out-of-bounds crop %+v", invalid)
		}
	}
}

func TestEditStreamPlanReplacesOnlyTheGivenParts(t *testing.T) {
	f := &fakeStream{planClips: `[{"id":"clip-001","start_seconds":95,"end_seconds":105}]`}
	cs := f.connect(t)
	var out streamPlanOut
	callTool(t, cs, "edit_stream_plan", map[string]any{
		"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"clips": []map[string]any{
			{"start_seconds": 10, "end_seconds": 20, "title": "Nuevo", "edit": map[string]any{"speed": 2, "source_volume": 0}},
			{"id": "clip-001", "start_seconds": 96, "end_seconds": 104},
		},
		"streamer_banner": map[string]any{"nick": "zack", "platform": "kick"},
	}, &out)
	if q, _ := url.ParseQuery(f.putQuery); q.Get("expected_updated_at") != "2026-11-06T10:00:00Z" {
		t.Errorf("put query %q", f.putQuery)
	}
	if got := string(f.savedPlan["clips"]); got != `[{"id":"clip-002","start_seconds":10,"end_seconds":20,"title":"Nuevo","edit":{"speed":2,"source_volume":0}},{"id":"clip-001","start_seconds":96,"end_seconds":104}]` {
		t.Errorf("saved clips %s", got)
	}
	if string(f.savedPlan["music"]) != `{"key":"song-7","volume":0.4}` || string(f.savedPlan["streamer_banner"]) != `{"nick":"zack","platform":"kick"}` {
		t.Errorf("plan fields %v", f.savedPlan)
	}
	if out.UpdatedAt != "2026-11-06T10:05:00.123Z" || len(out.Clips) != 2 || out.StreamerBanner.Nick != "zack" {
		t.Errorf("returned %+v", out)
	}

	callTool(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z", "clips": []any{}, "music": map[string]any{}}, &out)
	if string(f.savedPlan["clips"]) != `[]` || string(f.savedPlan["music"]) != `{}` {
		t.Errorf("clearing saved %s and %s", f.savedPlan["clips"], f.savedPlan["music"])
	}
}

func TestEditStreamPlanJoinsAndSeparatesMoments(t *testing.T) {
	f := &fakeStream{planClips: `[{"id":"clip-001","start_seconds":10,"end_seconds":20},{"id":"clip-002","start_seconds":30,"end_seconds":40},{"id":"clip-003","start_seconds":50,"end_seconds":60}]`}
	cs := f.connect(t)
	var out streamPlanOut
	callTool(t, cs, "edit_stream_plan", map[string]any{
		"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"groups": []map[string]any{{"clip_ids": []string{"clip-003", "clip-001"}, "title": "TRIPLE + ACE"}},
	}, &out)
	if got := string(f.savedPlan["groups"]); got != `[{"id":"group-001","clip_ids":["clip-003","clip-001"],"title":"TRIPLE + ACE"}]` {
		t.Errorf("saved groups %s", got)
	}
	if out.Shorts != 2 || len(out.Groups) != 1 || out.Groups[0].ClipIDs[0] != "clip-003" {
		t.Errorf("returned %+v", out)
	}
	callTool(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z", "groups": []any{}}, &out)
	if string(f.savedPlan["groups"]) != `[]` || out.Shorts != 3 {
		t.Errorf("separating saved %s, shorts %d", f.savedPlan["groups"], out.Shorts)
	}
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"groups": []map[string]any{{"clip_ids": []string{"clip-001"}}}}, "at least 2")
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"groups": []map[string]any{{"clip_ids": []string{"clip-001", "clip-999"}}}}, "not a moment of this plan")
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"groups": []map[string]any{{"clip_ids": []string{"clip-001", "clip-002"}}, {"clip_ids": []string{"clip-002", "clip-003"}}}}, "in two groups")
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"groups": []map[string]any{{"clip_ids": []string{"clip-001", "clip-002", "clip-001"}}}}, "lists moment clip-001 twice")
}

func TestEditStreamPlanKeepsTheSavedTitleOfReturnedGroups(t *testing.T) {
	long := strings.Repeat("Ronda larga ", 7)
	f := &fakeStream{
		planClips:  `[{"id":"clip-001","start_seconds":10,"end_seconds":20},{"id":"clip-002","start_seconds":30,"end_seconds":40}]`,
		planGroups: `[{"id":"group-001","clip_ids":["clip-001","clip-002"],"title":"` + long + `"}]`,
	}
	cs := f.connect(t)
	var read streamPlanOut
	callTool(t, cs, "get_stream_edit_plan", map[string]any{"id": testStreamID}, &read)
	if read.Groups[0].Title == long {
		t.Fatal("the read title was not shortened; the test needs a longer one")
	}
	group := read.Groups[0]
	group.ClipIDs = []string{"clip-002", "clip-001"}
	callTool(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": "2026-11-06T10:00:00Z",
		"groups": []planGroupArg{group}}, &read)
	want := `[{"id":"group-001","clip_ids":["clip-002","clip-001"],"title":"` + long + `"}]`
	if got := string(f.savedPlan["groups"]); got != want {
		t.Errorf("saved groups %s, want the saved title kept", got)
	}
}

func TestRenderStreamCountsAJoinedShortOnce(t *testing.T) {
	f := &fakeStream{
		planClips:  `[{"id":"clip-001","start_seconds":10,"end_seconds":20,"title":"Triple"},{"id":"clip-002","start_seconds":30,"end_seconds":40},{"id":"clip-003","start_seconds":50,"end_seconds":60}]`,
		planGroups: `[{"id":"group-001","clip_ids":["clip-003","clip-001"]}]`,
	}
	cs := f.connect(t)
	var ask streamRenderStartOut
	callTool(t, cs, "render_stream", map[string]any{"id": testStreamID, "variant": "streamer-landscape-16x9"}, &ask)
	if !ask.NeedsApproval || !strings.Contains(ask.Summary, "Renderizar 2 vídeos") || !strings.Contains(ask.Summary, "3 momentos, algunos unidos") {
		t.Errorf("summary %q", ask.Summary)
	}
	if want := ": clip-003 + Triple (0:50 a 1:00, 0:10 a 0:20); clip-002 (0:30 a 0:40)."; !strings.Contains(ask.Summary, want) {
		t.Errorf("summary %q does not list the Shorts as %q", ask.Summary, want)
	}
}

func TestEditStreamPlanRefusesBadInput(t *testing.T) {
	cs := (&fakeStream{}).connect(t)
	at := "2026-11-06T10:00:00Z"
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "music": map[string]any{"key": "song-7"}}, "expected_updated_at")
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": at}, "nothing to change")
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": at, "music": map[string]any{"key": "song-9"}}, "valid ids: song-7, song-8")
	twice := []map[string]any{{"id": "a", "start_seconds": 1, "end_seconds": 2}, {"id": "a", "start_seconds": 3, "end_seconds": 4}}
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": at, "clips": twice}, "listed twice")
}

func TestRenderStreamSummaryRendersTheChosenPlays(t *testing.T) {
	f := &fakeStream{scanStarts: 1}
	cs := f.connect(t)
	args := map[string]any{"id": testStreamID, "play_ids": []string{"play-001", "play-003"}}
	var ask streamRenderStartOut
	callTool(t, cs, "render_stream_summary", args, &ask)
	if !ask.NeedsApproval || !strings.Contains(ask.Summary, "con 2 jugadas seguidas (de 3 encontradas), unos 0:20") {
		t.Fatalf("summary %+v", ask)
	}
	args["approve"] = ask.ApprovalCode
	callTool(t, cs, "render_stream_summary", args, &streamRenderStartOut{})
	if f.summaryBody != `{"play_ids":["play-001","play-003"]}` {
		t.Errorf("summary body %q", f.summaryBody)
	}
	toolFails(t, cs, "render_stream_summary", map[string]any{"id": testStreamID, "play_ids": []string{"play-009"}}, "not a play of this stream")

	all := map[string]any{"id": testStreamID}
	callTool(t, cs, "render_stream_summary", all, &ask)
	all["approve"] = ask.ApprovalCode
	callTool(t, cs, "render_stream_summary", all, &streamRenderStartOut{})
	if f.summaryBody != "" {
		t.Errorf("every play sent %q, want no body", f.summaryBody)
	}
}

func TestRenderStreamSummaryIgnoresWarmupPlays(t *testing.T) {
	f := &fakeStream{scanStarts: 1, warmupPlay: "play-001"}
	cs := f.connect(t)
	args := map[string]any{"id": testStreamID, "ignore_warmup": true}
	var ask streamRenderStartOut
	callTool(t, cs, "render_stream_summary", args, &ask)
	if !ask.NeedsApproval || !strings.Contains(ask.Summary, "con 2 jugadas seguidas (de 3 encontradas)") || !strings.Contains(ask.Summary, "1 jugada del calentamiento") {
		t.Fatalf("summary %+v", ask)
	}
	args["approve"] = ask.ApprovalCode
	callTool(t, cs, "render_stream_summary", args, &streamRenderStartOut{})
	if f.summaryBody != `{"play_ids":["play-002","play-003"]}` {
		t.Errorf("summary body %q", f.summaryBody)
	}
	toolFails(t, cs, "render_stream_summary", map[string]any{"id": testStreamID, "ignore_warmup": true, "play_ids": []string{"play-001"}}, "from the warmup")
}

func TestRenderStreamSummaryRefusesIgnoreWarmupOnAnUncheckedScan(t *testing.T) {
	f := &fakeStream{scanStarts: 1, warmupPlay: "play-001", warmupNotChecked: true}
	cs := f.connect(t)
	toolFails(t, cs, "render_stream_summary", map[string]any{"id": testStreamID, "ignore_warmup": true}, "did not check for warmup")
}

func TestRescanKeepsTheVoiceSettingsOfTheLastSearch(t *testing.T) {
	f := &fakeStream{scanStarts: 1, savedVoice: `{"enabled":false,"sensitivity":5,"status":"off"}`}
	cs := f.connect(t)
	callTool(t, cs, "find_stream_plays", map[string]any{"id": testStreamID, "rescan": true}, &streamPlaysOut{})
	if want := `{"voice":false,"voice_sensitivity":5}`; strings.TrimSpace(f.scanBody) != want {
		t.Errorf("rescan sent %s, want %s", f.scanBody, want)
	}
	callTool(t, cs, "find_stream_plays", map[string]any{"id": testStreamID, "rescan": true, "voice": true}, &streamPlaysOut{})
	if want := `{"voice":true,"voice_sensitivity":5}`; strings.TrimSpace(f.scanBody) != want {
		t.Errorf("rescan with voice sent %s, want %s", f.scanBody, want)
	}
}

func TestRenderStreamSummaryNamesThePlaysNotCheckedForWarmup(t *testing.T) {
	f := &fakeStream{scanStarts: 1, warmupPlay: "play-001", uncheckedPlay: "play-002"}
	cs := f.connect(t)
	var ask streamRenderStartOut
	callTool(t, cs, "render_stream_summary", map[string]any{"id": testStreamID, "ignore_warmup": true}, &ask)
	if !strings.Contains(ask.Summary, "No se ha podido mirar el calentamiento de 1 jugada: va en el resumen.") {
		t.Fatalf("summary %q", ask.Summary)
	}
}

func TestEditStreamPlanKeepsTheSavedTextOfReturnedMoments(t *testing.T) {
	long := strings.Repeat("Título largo ", 8)
	f := &fakeStream{planClips: `[{"id":"clip-1","start_seconds":95,"end_seconds":105,"title":"` + long + `","edit":{"text_overlays":[{"text":"GG‍WP","position_y":0.2}]}},` +
		`{"id":"clip-2","start_seconds":200,"end_seconds":210,"title":"viejo"}]`}
	cs := f.connect(t)
	var read streamPlanOut
	callTool(t, cs, "get_stream_edit_plan", map[string]any{"id": testStreamID}, &read)
	if read.Clips[0].Title == long || read.Clips[0].Edit.TextOverlays[0].Text != "GGWP" {
		t.Fatalf("read was not cleaned: %+v", read.Clips[0])
	}
	read.Clips[0].StartSeconds = 96
	read.Clips[1].Title = "nuevo"
	callTool(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": read.UpdatedAt, "clips": read.Clips}, &streamPlanOut{})
	var saved []planClipArg
	if err := json.Unmarshal(f.savedPlan["clips"], &saved); err != nil {
		t.Fatal(err)
	}
	if saved[0].Title != long || saved[0].StartSeconds != 96 || saved[0].Edit.TextOverlays[0].Text != "GG‍WP" || saved[1].Title != "nuevo" {
		t.Errorf("saved clips %+v", saved)
	}
	tooLong := []map[string]any{{"start_seconds": 1, "end_seconds": 2, "title": strings.Repeat("x", maxTitleRunes+1)}}
	toolFails(t, cs, "edit_stream_plan", map[string]any{"id": testStreamID, "expected_updated_at": read.UpdatedAt, "clips": tooLong}, "at most")
}

func TestStreamFilesListsTheDeliveryPack(t *testing.T) {
	job := tuiclient.StreamJob{ID: testStreamID, RenderedOutputs: []tuiclient.StreamRenderedOutput{
		{Variant: "streamer-landscape-16x9", ClipID: "play-002", Stale: true},
	}}
	renders := map[string]tuiclient.StreamRenderState{"streamer-landscape-16x9": {Delivery: []tuiclient.StreamDeliveryEntry{
		{Name: "play-002.mp4", Kind: "video"}, {Name: "cover.jpg", Kind: "cover"}, {Name: "../x", Kind: "plan"}, {Name: "metadata.txt", Kind: "metadata"},
	}}}
	files := streamFiles(job, renders, "http://127.0.0.1:3000/", true)
	if len(files) != 2 || files[0].Name != "cover.jpg" || !files[0].Stale || files[1].Kind != "metadata" {
		t.Fatalf("files %+v", files)
	}
	if files[0].URL != "http://127.0.0.1:3000/api/streams/"+testStreamID+"/renders/streamer-landscape-16x9/delivery/cover.jpg" {
		t.Errorf("url %s", files[0].URL)
	}
}
