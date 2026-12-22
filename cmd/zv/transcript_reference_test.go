package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
	"github.com/rechedev9/cliphub/internal/teamvoice"
)

func uncorrectedLibrary(t *testing.T) (string, library.Match) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "jobs.db")
	repos, err := store.OpenSQLite(path)
	if err != nil {
		t.Fatal(err)
	}
	f := transcriptLibraryFixture{t: t, ctx: context.Background(), repo: repos.Library}
	m := f.match("mirage", "de_mirage")
	f.frases(m, "moly under Palas", "yolo clear")
	if err := repos.Close(); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(tacticalplan.Document{
		Demo:     tacticalplan.Demo{Map: "de_mirage"},
		Geometry: tacticalplan.MapGeometry{Callouts: []tacticalplan.Callout{{Name: "Palace", Samples: 40}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	tactical := filepath.Join(filepath.Dir(path), filepath.FromSlash(artifacts.LibraryTacticalIndexKey(m.DemoID)))
	if err := os.MkdirAll(filepath.Dir(tactical), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(tactical, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	return path, m
}

func TestTranscriptMeasureJudgesTheCorrectorAgainstAReferenceWithoutCorrections(t *testing.T) {
	path, m := uncorrectedLibrary(t)
	reference := filepath.Join(t.TempDir(), "reference.json")
	doc := transcriptReference{Model: "large.bin", Matches: []referenceMatch{{ID: m.ID, Tracks: []referenceTrack{
		{SteamID64: "76561198000000001", Windows: []teamvoice.ReferenceWindow{
			{StartMS: 0, EndMS: 60_000, Text: "Molly under Palas."},
			{StartMS: 60_000, EndMS: 120_000, Text: "Yolo, clear."},
		}},
		{SteamID64: "76561198000000002", Windows: []teamvoice.ReferenceWindow{{StartMS: 0, EndMS: 60_000, Text: ""}}},
	}}}}
	if err := writeJSONArtifact(reference, doc); err != nil {
		t.Fatal(err)
	}
	var stdout, stderr strings.Builder
	args := []string{"zv", "transcript", "measure", "--library", path, "--reference", reference}
	if code := Run(append(args, "--format", "json"), &stdout, &stderr, strings.NewReader(""), nil); code != exitSuccess {
		t.Fatalf("code = %d; stdout=%s stderr=%s", code, stdout.String(), stderr.String())
	}
	var got transcriptMeasureResult
	if err := json.Unmarshal([]byte(stdout.String()), &got); err != nil {
		t.Fatal(err)
	}
	if got.Total.Words != 5 || got.Total.VocabFixedWords != 1 || got.Total.VocabBrokenWords != 1 || len(got.Changes) != 2 {
		t.Fatalf("result = %+v; want molly fixed and Palas broken, as the second model wrote them", got)
	}
	stdout.Reset()
	if code := Run(args, &stdout, &stderr, strings.NewReader(""), nil); code != exitSuccess {
		t.Fatalf("text code = %d; stderr=%s", code, stderr.String())
	}
	if !strings.Contains(stdout.String(), "moly\tmolly\t1\t1\t0\n") || !strings.Contains(stdout.String(), "palas\tpalace\t1\t0\t1\n") {
		t.Fatalf("text output = %q; want each change with its verdict", stdout.String())
	}
}

func TestTranscriptReferenceSaysWhenNoDemoHasItsVoices(t *testing.T) {
	path, m := uncorrectedLibrary(t)
	out := filepath.Join(t.TempDir(), "reference.json")
	var stdout, stderr strings.Builder
	args := []string{"zv", "transcript", "reference", "--library", path, "--whisper", "whisper-cli", "--model", "large.bin", "--out", out}
	if code := Run(args, &stdout, &stderr, strings.NewReader(""), nil); code != exitUnexpected {
		t.Fatalf("code = %d; want a failure, not an empty reference", code)
	}
	if !strings.Contains(stdout.String(), m.ID.String()+"\tskipped") {
		t.Fatalf("stdout = %q; want the skipped match named", stdout.String())
	}
	if _, err := os.Stat(out); !os.IsNotExist(err) {
		t.Fatalf("an empty reference was written: %v", err)
	}
}

func TestTranscriptReferenceSkipsADemoItCouldNotMeasureLater(t *testing.T) {
	path, m := uncorrectedLibrary(t)
	if err := os.Remove(filepath.Join(filepath.Dir(path), filepath.FromSlash(artifacts.LibraryTacticalIndexKey(m.DemoID)))); err != nil {
		t.Fatal(err)
	}
	var stdout, stderr strings.Builder
	args := []string{"zv", "transcript", "reference", "--library", path, "--whisper", "whisper-cli", "--model", "large.bin", "--out", filepath.Join(t.TempDir(), "reference.json")}
	Run(args, &stdout, &stderr, strings.NewReader(""), nil)
	if !strings.Contains(stdout.String(), m.ID.String()+"\tskipped: it has no analysis") {
		t.Fatalf("stdout = %q; want the demo skipped before the model runs", stdout.String())
	}
}

func TestTranscriptReferenceShowsWhyTheModelDidNotRun(t *testing.T) {
	path, m := uncorrectedLibrary(t)
	voices := filepath.Join(filepath.Dir(path), "voice", "demo", m.DemoID.String())
	if err := os.MkdirAll(voices, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(voices, "demo-voice.json"), []byte(`{"tracks":[{"steamid64":"1","file":"1.ogg"}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	var stdout, stderr strings.Builder
	missing := filepath.Join(t.TempDir(), "no-ffmpeg")
	args := []string{"zv", "transcript", "reference", "--library", path, "--whisper", "whisper-cli", "--model", "large.bin", "--ffmpeg", missing, "--out", filepath.Join(t.TempDir(), "reference.json")}
	code := Run(args, &stdout, &stderr, strings.NewReader(""), nil)
	if code != exitUnexpected || strings.Contains(stdout.String(), "skipped") || !strings.Contains(stderr.String(), "no-ffmpeg") {
		t.Fatalf("code = %d, stdout = %q, stderr = %q; want the missing program named", code, stdout.String(), stderr.String())
	}
}

func TestTranscriptReferenceRefusesToMixTwoModels(t *testing.T) {
	path, _ := uncorrectedLibrary(t)
	out := filepath.Join(t.TempDir(), "reference.json")
	if err := writeJSONArtifact(out, transcriptReference{Model: "small.bin"}); err != nil {
		t.Fatal(err)
	}
	var stdout, stderr strings.Builder
	args := []string{"zv", "transcript", "reference", "--library", path, "--whisper", "whisper-cli", "--model", "large.bin", "--out", out}
	if code := Run(args, &stdout, &stderr, strings.NewReader(""), nil); code != exitUnexpected || !strings.Contains(stderr.String(), "small.bin") {
		t.Fatalf("code = %d, stderr = %q; want the other model named", code, stderr.String())
	}
}
