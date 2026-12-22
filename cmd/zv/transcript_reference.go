package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/teamvoice"
	"github.com/rechedev9/cliphub/internal/transcriptmeasure"
	"github.com/rechedev9/cliphub/internal/vocab"
)

type transcriptReference struct {
	Model   string           `json:"model"`
	Matches []referenceMatch `json:"matches"`
}

type referenceMatch struct {
	ID     uuid.UUID        `json:"id"`
	Tracks []referenceTrack `json:"tracks"`
}

type referenceTrack struct {
	SteamID64 string                      `json:"steamid64"`
	Windows   []teamvoice.ReferenceWindow `json:"windows"`
}

func runTranscriptReference(args []string, stdout, stderr io.Writer) int {
	if isSingleHelp(args) {
		fmt.Fprint(stdout, transcriptReferenceUsage)
		return exitSuccess
	}
	fs := flag.NewFlagSet("transcript reference", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	run := referenceRun{log: stdout}
	fs.StringVar(&run.library, "library", "", "path to a Studio library (jobs.db)")
	fs.StringVar(&run.reader.CLI, "whisper", "", "path to whisper-cli")
	fs.StringVar(&run.reader.Model, "model", "", "path to a whisper.cpp model")
	fs.StringVar(&run.out, "out", "", "reference JSON to write")
	ffmpeg := fs.String("ffmpeg", "ffmpeg", "path to FFmpeg")
	fs.Func("match", "only this match; repeatable", func(value string) error {
		id, err := uuid.Parse(value)
		run.only = append(run.only, id)
		return err
	})
	err := fs.Parse(args)
	if err == nil && fs.NArg() != 0 {
		err = fmt.Errorf("unexpected positional arg %q", fs.Arg(0))
	}
	if found, lookErr := exec.LookPath(run.reader.CLI); lookErr == nil {
		run.reader.CLI = found
	}
	for _, required := range []struct {
		flag string
		path *string
	}{{"--library", &run.library}, {"--whisper", &run.reader.CLI}, {"--model", &run.reader.Model}, {"--out", &run.out}} {
		if err != nil {
			break
		}
		if strings.TrimSpace(*required.path) == "" {
			err = fmt.Errorf("%s is required", required.flag)
			break
		}
		*required.path, err = filepath.Abs(*required.path)
	}
	if err != nil {
		return writeCommandError(args, stdout, stderr, err, transcriptReferenceUsage, exitInvalidArgs)
	}
	run.reader.Media = teamvoice.Media{FFmpeg: *ffmpeg}
	if err := run.write(context.Background()); err != nil {
		return writeCommandError(args, stdout, stderr, err, "", exitUnexpected)
	}
	return exitSuccess
}

type referenceRun struct {
	library string
	out     string
	only    []uuid.UUID
	reader  teamvoice.ReferenceReader
	log     io.Writer
}

func (r referenceRun) write(ctx context.Context) error {
	model := filepath.Base(r.reader.Model)
	ref, err := readTranscriptReference(r.out)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err == nil && ref.Model != model {
		return fmt.Errorf("%s was written with %s, not %s; choose another --out", r.out, ref.Model, model)
	}
	ref.Model = model
	repos, err := store.OpenSQLiteLibraryReadOnly(r.library)
	if err != nil {
		return err
	}
	defer repos.Close()
	files, err := storage.NewLocal(filepath.Dir(r.library))
	if err != nil {
		return err
	}
	lib := demoLibrary{repo: repos.Library, files: files}
	ready, err := repos.Library.ListDemoVoices(ctx, []string{library.TranscriptReady})
	if err != nil {
		return err
	}
	for _, id := range r.only {
		if !slices.ContainsFunc(ready, func(t library.DemoVoiceTranscript) bool { return t.MatchID == id }) {
			return fmt.Errorf("match %s has no finished transcript in %s", id, r.library)
		}
	}
	for _, t := range ready {
		done := slices.ContainsFunc(ref.Matches, func(m referenceMatch) bool { return m.ID == t.MatchID })
		if done || (len(r.only) > 0 && !slices.Contains(r.only, t.MatchID)) {
			continue
		}
		m, err := repos.Library.GetMatch(ctx, t.MatchID)
		if err != nil {
			return err
		}
		if _, ok := lib.vocabulary(ctx, m); !ok {
			fmt.Fprintf(r.log, "%s\tskipped: it has no analysis to build its vocabulary from\n", m.ID)
			continue
		}
		dir := filepath.Join(filepath.Dir(r.library), "voice", "demo", m.DemoID.String())
		if _, err := os.Stat(filepath.Join(dir, "demo-voice.json")); errors.Is(err, os.ErrNotExist) {
			fmt.Fprintf(r.log, "%s\tskipped: its voices are not on this PC\n", m.ID)
			continue
		}
		tracks, err := r.readTracks(ctx, dir)
		if err != nil {
			return fmt.Errorf("match %s: %w", m.ID, err)
		}
		ref.Matches = append(ref.Matches, referenceMatch{ID: m.ID, Tracks: tracks})
		if err := writeJSONArtifact(r.out, ref); err != nil {
			return err
		}
		fmt.Fprintf(r.log, "%s\t%s\t%d tracks\n", m.ID, demoTranscriptName(m), len(tracks))
	}
	for _, id := range r.only {
		if !slices.ContainsFunc(ref.Matches, func(m referenceMatch) bool { return m.ID == id }) {
			return fmt.Errorf("match %s is not in %s: it was skipped", id, r.out)
		}
	}
	if len(ref.Matches) == 0 {
		return errors.New("no demo of this library has a finished transcript, its analysis and its voices on this PC")
	}
	return nil
}

func (r referenceRun) readTracks(ctx context.Context, dir string) ([]referenceTrack, error) {
	raw, err := os.ReadFile(filepath.Join(dir, "demo-voice.json"))
	if err != nil {
		return nil, err
	}
	var index struct {
		Tracks []struct {
			SteamID64 string `json:"steamid64"`
			File      string `json:"file"`
		} `json:"tracks"`
	}
	if err := json.Unmarshal(raw, &index); err != nil {
		return nil, fmt.Errorf("read the voice index: %w", err)
	}
	out := []referenceTrack{}
	for _, t := range index.Tracks {
		file := filepath.FromSlash(t.File)
		if !filepath.IsLocal(file) {
			return nil, fmt.Errorf("voice track %q leaves its folder", t.File)
		}
		windows, err := r.reader.Read(ctx, filepath.Join(dir, file))
		if err != nil {
			return nil, err
		}
		out = append(out, referenceTrack{SteamID64: t.SteamID64, Windows: windows})
	}
	return out, nil
}

func readTranscriptReference(path string) (transcriptReference, error) {
	var ref transcriptReference
	raw, err := os.ReadFile(path)
	if err != nil {
		return ref, err
	}
	if err := json.Unmarshal(raw, &ref); err != nil {
		return ref, fmt.Errorf("read the reference %s: %w", path, err)
	}
	return ref, nil
}

type referenceMeasure struct {
	library   string
	reference string
}

func measureAgainstReference(ctx context.Context, in referenceMeasure) (transcriptMeasureResult, error) {
	result := transcriptMeasureResult{OK: true, Library: in.library, Transcripts: []measuredTranscript{}}
	ref, err := readTranscriptReference(in.reference)
	if err != nil {
		return result, err
	}
	result.Reference = ref.Model
	repos, err := store.OpenSQLiteLibraryReadOnly(in.library)
	if err != nil {
		return result, err
	}
	defer repos.Close()
	files, err := storage.NewLocal(filepath.Dir(in.library))
	if err != nil {
		return result, err
	}
	lib := demoLibrary{repo: repos.Library, files: files}
	var all []transcriptmeasure.Frase
	for _, rm := range ref.Matches {
		m, err := repos.Library.GetMatch(ctx, rm.ID)
		if err != nil {
			return result, fmt.Errorf("read match %s: %w", rm.ID, err)
		}
		v, ok := lib.vocabulary(ctx, m)
		if !ok {
			return result, fmt.Errorf("match %s has no analysis to build its vocabulary from", rm.ID)
		}
		lines, err := repos.Library.ListDemoVoiceLines(ctx, library.DemoVoiceLineFilter{MatchIDs: []uuid.UUID{rm.ID}, All: true})
		if err != nil {
			return result, err
		}
		frases, unplaced := referenceFrases(rm, lines, v)
		result.Transcripts = append(result.Transcripts, measuredTranscript{
			Source: "demo", ID: rm.ID.String(), Name: demoTranscriptName(m),
			Result: transcriptmeasure.Measure(frases), Unplaced: unplaced, Changes: transcriptmeasure.Judge(frases),
		})
		result.Unplaced += unplaced
		all = append(all, frases...)
	}
	result.Total, result.Changes = transcriptmeasure.Measure(all), transcriptmeasure.Judge(all)
	return result, nil
}

func referenceFrases(rm referenceMatch, lines []library.DemoVoiceLine, v vocab.Vocabulary) ([]transcriptmeasure.Frase, int) {
	var out []transcriptmeasure.Frase
	unplaced := 0
	for _, t := range rm.Tracks {
		track := transcriptmeasure.Track{}
		for _, w := range t.Windows {
			track.Windows = append(track.Windows, transcriptmeasure.Window{StartMS: w.StartMS, EndMS: w.EndMS, Text: w.Text})
		}
		for _, line := range lines {
			if line.SteamID64 != t.SteamID64 {
				continue
			}
			heard := line.HeardText()
			track.Frases = append(track.Frases, transcriptmeasure.Frase{
				Heard: heard, Vocab: vocab.Correct(vocab.Phrase{Text: heard}, v).Text, StartMS: line.StartMS, EndMS: line.EndMS,
			})
		}
		frases, missed := transcriptmeasure.AgainstReference(track)
		out, unplaced = append(out, frases...), unplaced+missed
	}
	return out, unplaced
}
