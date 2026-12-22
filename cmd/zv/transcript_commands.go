package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"path/filepath"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/demovocab"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
	"github.com/rechedev9/cliphub/internal/transcriptmeasure"
	"github.com/rechedev9/cliphub/internal/vocab"
)

type measuredTranscript struct {
	Source string `json:"source"`
	ID     string `json:"id"`
	Name   string `json:"name"`
	transcriptmeasure.Result
	Unplaced int                         `json:"unplaced_frases,omitempty"`
	Changes  []transcriptmeasure.Verdict `json:"changes,omitempty"`
}

type transcriptMeasureResult struct {
	OK          bool                        `json:"ok"`
	Library     string                      `json:"library"`
	Reference   string                      `json:"reference,omitempty"`
	Transcripts []measuredTranscript        `json:"transcripts"`
	Total       transcriptmeasure.Result    `json:"total"`
	Unplaced    int                         `json:"unplaced_frases,omitempty"`
	Changes     []transcriptmeasure.Verdict `json:"changes,omitempty"`
}

type editedTranscript struct {
	source string
	id     string
	name   string
	frases []transcriptmeasure.Frase
}

func runTranscript(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprint(stderr, transcriptUsage)
		return exitInvalidArgs
	}
	if isHelp(args[0]) {
		fmt.Fprint(stdout, transcriptUsage)
		return exitSuccess
	}
	switch args[0] {
	case "measure":
		return runTranscriptMeasure(args[1:], stdout, stderr)
	case "reference":
		return runTranscriptReference(args[1:], stdout, stderr)
	}
	fmt.Fprintf(stderr, "unknown transcript command %q\n%s", args[0], transcriptUsage)
	return exitInvalidArgs
}

func runTranscriptMeasure(args []string, stdout, stderr io.Writer) int {
	if isSingleHelp(args) {
		fmt.Fprint(stdout, transcriptMeasureUsage)
		return exitSuccess
	}
	fs := flag.NewFlagSet("transcript measure", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	libraryPath := fs.String("library", "", "path to a Studio library (jobs.db)")
	referencePath := fs.String("reference", "", "transcript reference JSON to measure against instead of the corrections")
	format := fs.String("format", "text", "text or json")
	if err := fs.Parse(args); err != nil {
		return writeCommandError(args, stdout, stderr, err, transcriptMeasureUsage, exitInvalidArgs)
	}
	if fs.NArg() != 0 {
		return writeCommandError(args, stdout, stderr, fmt.Errorf("unexpected positional arg %q", fs.Arg(0)), transcriptMeasureUsage, exitInvalidArgs)
	}
	if strings.TrimSpace(*libraryPath) == "" {
		return writeCommandError(args, stdout, stderr, fmt.Errorf("--library is required"), transcriptMeasureUsage, exitInvalidArgs)
	}
	if *format != "text" && *format != "json" {
		return writeCommandError(args, stdout, stderr, fmt.Errorf("unsupported format %q", *format), transcriptMeasureUsage, exitInvalidArgs)
	}
	absLibrary, _ := filepath.Abs(*libraryPath)
	var result transcriptMeasureResult
	var err error
	if *referencePath != "" {
		result, err = measureAgainstReference(context.Background(), referenceMeasure{library: absLibrary, reference: *referencePath})
	} else {
		result, err = measureLibraryTranscripts(context.Background(), absLibrary)
	}
	if err != nil {
		return writeCommandError(args, stdout, stderr, err, "", exitUnexpected)
	}
	if *format == "json" {
		if err := writeJSON(stdout, result); err != nil {
			fmt.Fprintf(stderr, "error: write transcript measure result: %v\n", err)
			return exitUnexpected
		}
		return exitSuccess
	}
	writeTranscriptMeasureText(stdout, result)
	return exitSuccess
}

func measureLibraryTranscripts(ctx context.Context, libraryPath string) (transcriptMeasureResult, error) {
	result := transcriptMeasureResult{OK: true, Library: libraryPath, Transcripts: []measuredTranscript{}}
	repos, err := store.OpenSQLiteLibraryReadOnly(libraryPath)
	if err != nil {
		return result, err
	}
	defer repos.Close()
	files, err := storage.NewLocal(filepath.Dir(libraryPath))
	if err != nil {
		return result, err
	}
	edited, err := editedDemoTranscripts(ctx, demoLibrary{repo: repos.Library, files: files})
	if err != nil {
		return result, err
	}
	streams, err := editedStreamTranscripts(ctx, streamLibrary{jobs: repos.Streams, demos: repos.Library})
	if err != nil {
		return result, err
	}
	edited = append(edited, streams...)
	var all []transcriptmeasure.Frase
	for _, transcript := range edited {
		result.Transcripts = append(result.Transcripts, measuredTranscript{
			Source: transcript.source, ID: transcript.id, Name: transcript.name,
			Result: transcriptmeasure.Measure(transcript.frases),
		})
		all = append(all, transcript.frases...)
	}
	result.Total = transcriptmeasure.Measure(all)
	return result, nil
}

type demoLibrary struct {
	repo  store.LibraryRepository
	files *storage.Local
}

func editedDemoTranscripts(ctx context.Context, lib demoLibrary) ([]editedTranscript, error) {
	repo := lib.repo
	lines, err := repo.ListDemoVoiceLines(ctx, library.DemoVoiceLineFilter{All: true})
	if err != nil {
		return nil, err
	}
	var out []editedTranscript
	for start := 0; start < len(lines); {
		end, edited := start, false
		frases := []transcriptmeasure.Frase{}
		for ; end < len(lines) && lines[end].MatchID == lines[start].MatchID; end++ {
			line := lines[end]
			heard := line.HeardText()
			edited = edited || line.Corrected || line.Discarded
			frases = append(frases, transcriptmeasure.Frase{
				Heard: heard, Text: line.Text, Discarded: line.Discarded, StartMS: line.StartMS, EndMS: line.EndMS,
			})
		}
		matchID := lines[start].MatchID
		start = end
		if !edited {
			continue
		}
		m, err := repo.GetMatch(ctx, matchID)
		if err != nil {
			return nil, fmt.Errorf("read match %s: %w", matchID, err)
		}
		if v, ok := lib.vocabulary(ctx, m); ok {
			for i := range frases {
				frases[i].Vocab = vocab.Correct(vocab.Phrase{Text: frases[i].Heard}, v).Text
			}
		}
		out = append(out, editedTranscript{source: "demo", id: matchID.String(), name: demoTranscriptName(m), frases: frases})
	}
	return out, nil
}

type streamLibrary struct {
	jobs  store.StreamJobRepository
	demos store.LibraryRepository
}

func editedStreamTranscripts(ctx context.Context, lib streamLibrary) ([]editedTranscript, error) {
	repo := lib.jobs
	transcripts, err := repo.ListStreamVoices(ctx, []string{library.TranscriptQueued, library.TranscriptRunning, library.TranscriptReady, library.TranscriptFailed})
	if err != nil {
		return nil, err
	}
	var out []editedTranscript
	for _, transcript := range transcripts {
		lines, err := repo.ListStreamVoiceLines(ctx, transcript.JobID)
		if err != nil {
			return nil, err
		}
		edited := false
		frases := make([]transcriptmeasure.Frase, 0, len(lines))
		for _, line := range lines {
			heard := line.HeardText()
			edited = edited || line.Corrected || line.Discarded
			frases = append(frases, transcriptmeasure.Frase{
				Heard: heard, Text: line.Text, Discarded: line.Discarded, StartMS: line.StartMS, EndMS: line.EndMS,
			})
		}
		if !edited {
			continue
		}
		job, err := repo.Get(ctx, transcript.JobID)
		if err != nil {
			return nil, fmt.Errorf("read stream %s: %w", transcript.JobID, err)
		}
		v := demovocab.BuildStream(ctx, demovocab.StreamSources{Demos: lib.demos, Streams: otherStreamFrases{repo: repo, skip: transcript.JobID}})
		for i := range frases {
			frases[i].Vocab = vocab.Correct(vocab.Phrase{Text: frases[i].Heard}, v).Text
		}
		out = append(out, editedTranscript{source: "stream", id: transcript.JobID.String(), name: streamTranscriptName(job), frases: frases})
	}
	return out, nil
}

func streamTranscriptName(job streamclips.Job) string {
	if title := strings.TrimSpace(job.Title); title != "" {
		return title
	}
	if job.PublicSourceURL != "" {
		return job.PublicSourceURL
	}
	return filepath.Base(filepath.FromSlash(job.SourcePath))
}

func (lib demoLibrary) vocabulary(ctx context.Context, m library.Match) (vocab.Vocabulary, bool) {
	rc, err := lib.files.Open(artifacts.LibraryTacticalIndexKey(m.DemoID))
	if err != nil {
		return vocab.Vocabulary{}, false
	}
	defer rc.Close()
	var doc tacticalplan.Document
	if err := json.NewDecoder(rc).Decode(&doc); err != nil {
		return vocab.Vocabulary{}, false
	}
	return demovocab.Build(ctx, demovocab.Sources{Document: doc, Names: lib.repo, Corrections: otherMatchFrases{repo: lib.repo, skip: m.ID}}), true
}

type otherMatchFrases struct {
	repo store.LibraryRepository
	skip uuid.UUID
}

func (o otherMatchFrases) ListDemoVoiceCorrections(ctx context.Context) ([]library.VoiceCorrection, error) {
	corrections, err := o.repo.ListDemoVoiceCorrections(ctx)
	return slices.DeleteFunc(corrections, func(c library.VoiceCorrection) bool { return c.SourceID == o.skip }), err
}

type otherStreamFrases struct {
	repo store.StreamVoiceRepository
	skip uuid.UUID
}

func (o otherStreamFrases) ListStreamVoiceCorrections(ctx context.Context) ([]library.VoiceCorrection, error) {
	corrections, err := o.repo.ListStreamVoiceCorrections(ctx)
	return slices.DeleteFunc(corrections, func(c library.VoiceCorrection) bool { return c.SourceID == o.skip }), err
}

func demoTranscriptName(m library.Match) string {
	if title := strings.TrimSpace(m.DemoTitle); title != "" {
		return title
	}
	if len(m.Teams) != 2 {
		return m.Map
	}
	return fmt.Sprintf("%s %s %d-%d %s", m.Map, teamLabel(m.Teams[0]), m.Teams[0].Score, m.Teams[1].Score, teamLabel(m.Teams[1]))
}

func teamLabel(team library.MatchTeam) string {
	if team.TeamName != "" {
		return team.TeamName
	}
	if team.ClanName != "" {
		return team.ClanName
	}
	return team.Key
}

func writeTranscriptMeasureText(w io.Writer, result transcriptMeasureResult) {
	if len(result.Transcripts) == 0 {
		fmt.Fprintf(w, "no corrected or discarded frases in %s\n", result.Library)
		return
	}
	fmt.Fprintln(w, "source\tid\tname\twords\tcorrected_words\tcorrected_share\tfrases\tdiscarded\tspeech_min\tdiscarded_per_min\tvocab_corrected_words\tvocab_corrected_share\tvocab_fixed\tvocab_broken")
	for _, transcript := range result.Transcripts {
		writeTranscriptMeasureRow(w, []string{transcript.Source, transcript.ID, transcript.Name}, transcript.Result)
	}
	writeTranscriptMeasureRow(w, []string{"total", "-", fmt.Sprintf("%d transcripts", len(result.Transcripts))}, result.Total)
	if result.Reference == "" {
		return
	}
	fmt.Fprintf(w, "\nfrases outside every reference window: %d\nheard\twritten\ttimes\tfixed\tbroken\n", result.Unplaced)
	for _, c := range result.Changes {
		fmt.Fprintf(w, "%s\t%s\t%d\t%d\t%d\n", c.Heard, c.Written, c.Times, c.Fixed, c.Broken)
	}
}

func writeTranscriptMeasureRow(w io.Writer, labels []string, r transcriptmeasure.Result) {
	fmt.Fprintf(w, "%s\t%d\t%d\t%.1f%%\t%d\t%d\t%.2f\t%.2f\t%d\t%.1f%%\t%d\t%d\n", strings.Join(labels, "\t"),
		r.Words, r.CorrectedWords, r.CorrectedShare*100, r.Frases, r.DiscardedFrases, float64(r.SpeechMS)/60_000, r.DiscardedPerMinute,
		r.VocabCorrectedWords, r.VocabCorrectedShare*100, r.VocabFixedWords, r.VocabBrokenWords)
}
