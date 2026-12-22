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
	var frases []Frase
	for _, said := range [][3]string{
		{"flesh now", "flash now", "Flash now"},
		{"flesh out", "flash out", "flesh out"},
		{"flesh it", "flash it", "fresh it"},
		{"flash first then flesh", "flash first then flash", "flash first then fresh"},
		{"same", "same", "other"},
	} {
		got, _ := AgainstReference(Track{
			Windows: []Window{{EndMS: 1000, Text: said[2]}},
			Frases:  []Frase{{Heard: said[0], Vocab: said[1], EndMS: 1000}},
		})
		frases = append(frases, got...)
	}
	want := Verdict{Change: vocab.Change{Heard: "flesh", Written: "flash"}, Times: 4, Fixed: 1, Broken: 1}
	if got := Judge(frases); len(got) != 1 || got[0] != want {
		t.Fatalf("Judge = %+v, want %+v", got, want)
	}
}

func TestJudgeKeepsTheChangesOfTwoFrasesApart(t *testing.T) {
	frases, _ := AgainstReference(Track{
		Windows: []Window{{EndMS: 2000, Text: "amain flash"}},
		Frases: []Frase{
			{Heard: "a main", Vocab: "amain", EndMS: 1000},
			{Heard: "flesh", Vocab: "flash", StartMS: 1000, EndMS: 2000},
		},
	})
	if got := Judge(frases); len(got) != 2 {
		t.Fatalf("Judge = %+v; want one change for each frase", got)
	}
}
