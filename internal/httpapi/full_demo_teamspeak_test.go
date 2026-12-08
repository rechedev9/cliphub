package httpapi

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"path"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/subtitles"
	"github.com/rechedev9/cliphub/internal/voicecomms"
)

func seedCachedNoPacketsForHTTP(t *testing.T, files *fakeStorage, id uuid.UUID, demoHash, target string) {
	t.Helper()
	h := sha256.Sum256([]byte(demoHash + "\n" + target + "\n" + voicecomms.ExtractorVersion))
	prefix, err := artifacts.FullDemoVoicePrefix(id, hex.EncodeToString(h[:]))
	if err != nil {
		t.Fatal(err)
	}
	index := voicecomms.Index{
		SchemaVersion: "1.0",
		Demo:          "jobs/" + id.String() + "/source.dem",
		Tickrate:      100,
		Tracks:        []voicecomms.Track{},
	}
	indexBytes, err := json.Marshal(index)
	if err != nil {
		t.Fatal(err)
	}
	indexKey := path.Join(prefix, "voice-index.json")
	if err := files.Put(indexKey, bytes.NewReader(indexBytes)); err != nil {
		t.Fatal(err)
	}
	indexHash := sha256.Sum256(indexBytes)
	stored := voicecomms.StoredExtraction{
		Result: voicecomms.ExtractionResult{
			Availability:     voicecomms.NoPackets,
			ExtractorVersion: voicecomms.ExtractorVersion,
			ClockKind:        "ingame_tick",
			Index:            index,
			Activity:         []voicecomms.ActivityRange{},
		},
		IndexKey:    indexKey,
		IndexHash:   hex.EncodeToString(indexHash[:]),
		TrackHashes: map[string]string{},
	}
	storedBytes, err := json.Marshal(stored)
	if err != nil {
		t.Fatal(err)
	}
	if err := files.Put(path.Join(prefix, "extraction.json"), bytes.NewReader(storedBytes)); err != nil {
		t.Fatal(err)
	}
}

func TestFullDemoPlanAndSubtitlesFallbackToTeamSpeakWhenDemoHasNoVoicePackets(t *testing.T) {
	repo := store.NewMemoryLibraryRepository()
	jobsRepo := newFakeRepo()
	files := localFakeStorage{fakeStorage: newFakeStorage(), root: t.TempDir()}
	voiceDir := t.TempDir()
	h := NewHandlers(jobsRepo, files, &fakeQueue{}, WithLibrary(repo), WithVoice(VoiceDeps{
		Dir:         voiceDir,
		Media:       fakeVoiceMedia{},
		Transcriber: &fakeTranscriber{},
	}))

	demoBytes := []byte("contract-fixture-only-not-a-playable-demo")
	demoSum := sha256.Sum256(demoBytes)
	demoHash := hex.EncodeToString(demoSum[:])
	const target = "76561198000000001"
	id := uuid.New()
	kp := killplan.NewPlan()
	kp.Demo = killplan.Demo{SHA256: demoHash, Tickrate: 100, DurationTicks: 25000}
	kp.Target.SteamID64 = target
	kp.Segments = []killplan.Segment{{ID: "seg-001", TickStart: 2000, TickEnd: 4000}}
	j := job.Job{ID: id, DemoPath: "jobs/" + id.String() + "/source.dem", TargetSteamID: target, Status: job.StatusParsed, KillPlan: &kp}
	jobsRepo.jobs[id] = j
	if err := files.Put(j.DemoPath, bytes.NewReader(demoBytes)); err != nil {
		t.Fatal(err)
	}
	seedCachedNoPacketsForHTTP(t, files.fakeStorage, id, demoHash, target)

	facts := recapplan.Facts{
		SchemaVersion:   recapplan.DocumentVersion,
		DemoSHA256:      demoHash,
		TargetSteamID64: target,
		ClockKind:       recapplan.ClockIngame,
		TickRate:        100,
		EndTick:         25000,
		Complete:        true,
		Warnings:        []recapplan.Notice{},
		Rounds: []recapplan.RoundFacts{
			{ID: "round-001", Number: 1, StartTick: 1000, FreezeEndTick: 2500, RoundEndTick: 9500, NextStartTick: 10000, Evidence: "round-events", Kills: []killplan.Kill{}, Utility: []killplan.UtilityThrow{}},
		},
		Crosshairs: []recapplan.CrosshairSample{{Tick: 0, Code: "CSGO-WsnnD-eHaMw-QNDf9-oxuDh-ydOUD"}},
	}
	if err := recapplan.StoreFacts(files.fakeStorage, id, facts); err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()
	env := libraryTestEnv{t: t, repo: repo, storage: files.fakeStorage, h: h, router: Routes(h)}
	m := env.seedLibraryMatch(demoHash, "Alpha", "Bravo")
	if err := repo.LinkDemoJob(ctx, m.DemoID, id); err != nil {
		t.Fatal(err)
	}
	if ffmpeg, lookErr := exec.LookPath("ffmpeg"); lookErr == nil {
		cmd := exec.CommandContext(ctx, ffmpeg,
			"-y", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "0.5",
			"-c:a", "libopus", filepath.Join(voiceDir, "igl.ogg"),
		)
		if out, cmdErr := cmd.CombinedOutput(); cmdErr != nil {
			t.Fatalf("create silent ogg: %v\n%s", cmdErr, out)
		}
	} else {
		t.Skip("ffmpeg not found in PATH for TeamSpeak alignment")
	}
	if _, err := repo.AddVoiceTracks(ctx, library.VoiceAdd{
		MatchID: m.ID,
		Sync:    library.VoiceSync{State: library.VoiceAuto, Method: library.VoiceMethodManual, OffsetMS: 0},
		Tracks: []library.VoiceTrack{
			{
				Track:      1,
				StoredKey:  "igl.ogg",
				Label:      "IGL",
				SteamID64:  target,
				DurationMS: 60000,
				Speech:     []library.VoiceSpan{{StartMS: 2000, EndMS: 5000}},
			},
		},
	}); err != nil {
		t.Fatal(err)
	}
	lines := []library.VoiceLine{
		{Track: 1, StartMS: 25000, EndMS: 28000, Text: "Vamos B"},
	}
	if err := repo.SetVoiceTranscript(ctx, library.VoiceTranscriptUpdate{
		MatchID:    m.ID,
		Transcript: library.VoiceTranscript{State: library.TranscriptReady},
		Lines:      &lines,
	}); err != nil {
		t.Fatal(err)
	}

	opts := recapplan.DefaultOptions()
	opts.Audio.Voice.Enabled = true
	opts.Audio.Music.Enabled = false
	planResp := fullDemoAPIRequest(t, h, j, "/full-demo/plan", map[string]any{"options": opts})
	if planResp.Code != http.StatusCreated {
		t.Fatalf("POST /full-demo/plan = %d %s", planResp.Code, planResp.Body.String())
	}
	var doc recapplan.Document
	if err := json.Unmarshal(planResp.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Voice.Availability != voicecomms.Available || doc.Voice.ExtractorVersion != voicecomms.TeamSpeakExtractorVersion {
		t.Fatalf("expected TeamSpeak fallback voice in plan, got %+v", doc.Voice)
	}

	subRW := httptest.NewRecorder()
	env.router.ServeHTTP(subRW, httptest.NewRequest(http.MethodGet, "/api/jobs/"+id.String()+"/subtitles", nil))
	if subRW.Code != http.StatusOK {
		t.Fatalf("GET /subtitles = %d %s", subRW.Code, subRW.Body.String())
	}
	var subs jobSubtitles
	if err := json.Unmarshal(subRW.Body.Bytes(), &subs); err != nil {
		t.Fatal(err)
	}
	if subs.Availability != voicecomms.Available {
		t.Fatalf("unexpected subtitles availability: %+v", subs)
	}

	lookup, err := h.Subtitles(ctx, subtitles.Request{JobID: id, Target: target})
	if err != nil {
		t.Fatalf("h.Subtitles = %v", err)
	}
	track, ok := lookup.Track()
	if !ok || len(track.Phrases) != 1 || track.Phrases[0].Text != "Vamos B" || track.Phrases[0].Speaker != "IGL" || track.Phrases[0].StartTick <= 0 || track.Phrases[0].EndTick <= track.Phrases[0].StartTick {
		t.Fatalf("unexpected fallback subtitle lookup track: ok=%t track=%+v", ok, track)
	}
}
