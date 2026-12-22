package transcriptmeasure

import (
	"testing"

	"github.com/rechedev9/cliphub/internal/vocab"
)

func TestAgainstReferenceMeasuresEachWindowAsOneFrase(t *testing.T) {
	frases, unplaced := AgainstReference(Track{
		Windows: []Window{
			{StartMS: 0, EndMS: 10_000, Text: "Molly under palace, go."},
			{StartMS: 20_000, EndMS: 30_000, Text: ""},
			{StartMS: 40_000, EndMS: 41_000, Text: ""},
		},
		Frases: []Frase{
			{Heard: "moly under Palas", Vocab: "molly under palace", StartMS: 1000, EndMS: 3000},
			{Heard: "go", StartMS: 4000, EndMS: 4500},
			{Heard: "thanks", StartMS: 21_000, EndMS: 22_000},
			{Heard: "far", StartMS: 90_000, EndMS: 91_000},
		},
	})
	if unplaced != 1 {
		t.Fatalf("unplaced = %d; want the frase no window covers", unplaced)
	}
	got := Measure(frases)
	if got.Frases != 2 || got.DiscardedFrases != 1 || got.Words != 4 || got.CorrectedWords != 2 || got.VocabCorrectedWords != 0 || got.VocabFixedWords != 2 || got.VocabBrokenWords != 0 {
		t.Fatalf("Measure = %+v; want two words fixed, and the window without words counted as invented", got)
	}
}

func TestJudgeCountsNoFixWhenTheReferenceHeardSomethingElse(t *testing.T) {
	got := Judge([]Frase{
		{Heard: "flesh now", Vocab: "flash now", Text: "Flash now"},
		{Heard: "flesh out", Vocab: "flash out", Text: "flesh out"},
		{Heard: "flesh it", Vocab: "flash it", Text: "fresh it"},
		{Heard: "same", Vocab: "same", Text: "other"},
	})
	want := Verdict{Change: vocab.Change{Heard: "flesh", Written: "flash"}, Times: 3, Fixed: 1, Broken: 1}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("Judge = %+v, want %+v", got, want)
	}
}
