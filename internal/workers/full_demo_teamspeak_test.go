package workers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path"
	"path/filepath"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/subtitles"
	"github.com/rechedev9/cliphub/internal/voicecomms"
)

func seedCachedNoPacketsExtraction(t *testing.T, store *fakeStorage, id uuid.UUID, demoHash, target string) {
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
	if err := store.Put(indexKey, bytes.NewReader(indexBytes)); err != nil {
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
	if err := store.Put(path.Join(prefix, "extraction.json"), bytes.NewReader(storedBytes)); err != nil {
		t.Fatal(err)
	}
}

func TestFullDemoTeamSpeakFallbackResolvesApprovalAndMaterializesExecution(t *testing.T) {
	const target = "76561198000000001"
	store := newFakeStorage()
	id := uuid.New()
	demoBytes := []byte("teamspeak-fallback-demo-bytes")
	demoSum := sha256.Sum256(demoBytes)
	demoHash := hex.EncodeToString(demoSum[:])
	demoKey := "jobs/" + id.String() + "/source.dem"
	if err := store.Put(demoKey, bytes.NewReader(demoBytes)); err != nil {
		t.Fatal(err)
	}
	seedCachedNoPacketsExtraction(t, store, id, demoHash, target)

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
	if err := recapplan.StoreFacts(store, id, facts); err != nil {
		t.Fatal(err)
	}
	hudState := customhud.Example()
	hudState.Tick = 900
	hudKey := path.Join("jobs", id.String(), "full-demo", "hud", customhud.TelemetryVersion, demoHash+"-"+target+".json")
	hudBytes, err := json.Marshal(customhud.Timeline{
		Version:       customhud.TelemetryVersion,
		DemoSHA256:    demoHash,
		TargetSteamID: target,
		Map:           "de_mirage",
		TickRate:      100,
		EndTick:       25000,
		Snapshots:     []customhud.Snapshot{hudState},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Put(hudKey, bytes.NewReader(hudBytes)); err != nil {
		t.Fatal(err)
	}

	tsDir := t.TempDir()
	tsTrack := filepath.Join(tsDir, "igl.ogg")
	if err := os.WriteFile(tsTrack, []byte("OggS-ts-fallback-audio"), 0o600); err != nil {
		t.Fatal(err)
	}
	tsStored, err := voicecomms.EnsureTeamSpeakStored(context.Background(), store, voicecomms.TeamSpeakInput{
		JobID:    id,
		DemoHash: demoHash,
		Target:   target,
		Tickrate: 100,
		OffsetMS: 0,
		Tracks: []voicecomms.TeamSpeakTrack{
			{
				Track:      1,
				SteamID64:  target,
				Label:      "IGL",
				Path:       tsTrack,
				DurationMS: 60000,
				Speech:     [][2]int64{{2000, 4500}},
			},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if tsStored.Result.Availability != voicecomms.Available || tsStored.Result.ExtractorVersion != voicecomms.TeamSpeakExtractorVersion {
		t.Fatalf("unexpected ts extraction result: %+v", tsStored.Result)
	}

	opts := recapplan.DefaultOptions()
	opts.Audio.Voice.Enabled = true
	opts.Audio.Music.Enabled = false
	doc, err := recapplan.Plan(facts, opts, recapplan.VoiceFromExtraction(tsStored), nil, artifacts.FullDemoFactsKey(id))
	if err != nil {
		t.Fatal(err)
	}
	if err := recapplan.SaveDocument(store, id, doc); err != nil {
		t.Fatal(err)
	}

	proposed := recapplan.Snapshot{
		Document: doc,
		Approval: recapplan.Approval{PlanHash: doc.PlanHash, AllowSafeTailTrim: opts.Editorial.AllowSafeTailTrim, Timestamp: time.Now().UTC()},
	}
	resolved, err := recapplan.ResolveApproval(context.Background(), store, id, demoKey, target, "", proposed)
	if err != nil {
		t.Fatalf("ResolveApproval with TeamSpeak fallback = %v", err)
	}
	if resolved.Document.Voice.ExtractorVersion != voicecomms.TeamSpeakExtractorVersion || resolved.Document.Voice.Availability != voicecomms.Available {
		t.Fatalf("resolved voice = %+v", resolved.Document.Voice)
	}

	j := job.Job{ID: id, DemoPath: demoKey, TargetSteamID: target}
	w := NewRenderWorker(newFakeRepo(), store, RenderWorkerConfig{WorkDir: t.TempDir()})
	execDir := t.TempDir()
	subs := &subtitles.Track{
		Phrases: []subtitles.Phrase{
			{ID: "ts-1", Speaker: "IGL", SteamID64: target, Slot: 1, Text: "Vamos B", StartTick: 2600, EndTick: 2900},
		},
	}
	execPath, err := w.materializeFullDemoExecution(context.Background(), fullDemoExecutionInput{
		job:       j,
		snapshot:  resolved,
		dir:       execDir,
		subtitles: subs,
	})
	if err != nil {
		t.Fatalf("materializeFullDemoExecution = %v", err)
	}
	raw, err := os.ReadFile(execPath)
	if err != nil {
		t.Fatal(err)
	}
	var execution editor.FullDemoExecution
	if err := json.Unmarshal(raw, &execution); err != nil {
		t.Fatal(err)
	}
	if len(execution.VoiceTracks) != 1 || execution.VoiceTracks[0].SteamID64 != target {
		t.Fatalf("execution voice_tracks = %+v", execution.VoiceTracks)
	}
	if _, err := os.Stat(execution.VoiceTracks[0].Path); err != nil {
		t.Fatalf("materialized voice track missing: %v", err)
	}
	if execution.Subtitles == nil || len(execution.Subtitles.Phrases) != 1 || execution.Subtitles.Phrases[0].Text != "Vamos B" {
		t.Fatalf("execution subtitles = %+v", execution.Subtitles)
	}
}
