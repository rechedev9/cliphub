package transcriptmeasure

import (
	"cmp"
	"slices"
	"strings"

	"github.com/rechedev9/cliphub/internal/vocab"
)

type Window struct {
	StartMS int64
	EndMS   int64
	Text    string
}

type Track struct {
	Windows []Window
	Frases  []Frase
}

func AgainstReference(t Track) (frases []Frase, unplaced int) {
	heard, written := make([][]string, len(t.Windows)), make([][]string, len(t.Windows))
	changes := make([][]vocab.Change, len(t.Windows))
	for _, f := range t.Frases {
		at, most := -1, int64(0)
		for i, w := range t.Windows {
			if shared := min(f.EndMS, w.EndMS) - max(f.StartMS, w.StartMS); shared > most {
				at, most = i, shared
			}
		}
		if at < 0 {
			unplaced++
			continue
		}
		heard[at] = append(heard[at], f.Heard)
		said := cmp.Or(f.Vocab, f.Heard)
		written[at] = append(written[at], said)
		changes[at] = append(changes[at], vocab.Changes(strings.ToLower(f.Heard), strings.ToLower(said))...)
	}
	for i, w := range t.Windows {
		if len(heard[i]) == 0 && len(words(w.Text)) == 0 {
			continue
		}
		frases = append(frases, Frase{
			Heard: strings.Join(heard[i], " "), Vocab: strings.Join(written[i], " "), Text: w.Text,
			Discarded: len(words(w.Text)) == 0, StartMS: w.StartMS, EndMS: w.EndMS, Changes: changes[i],
		})
	}
	return frases, unplaced
}

type Verdict struct {
	vocab.Change
	Times  int `json:"times"`
	Fixed  int `json:"fixed"`
	Broken int `json:"broken"`
}

func Judge(frases []Frase) []Verdict {
	byChange := map[vocab.Change]*Verdict{}
	for _, f := range frases {
		text, before := words(f.Text), words(f.Heard)
		for _, c := range f.Changes {
			v := byChange[c]
			if v == nil {
				v = &Verdict{Change: c}
				byChange[c] = v
			}
			v.Times++
			written, heard := words(c.Written), words(c.Heard)
			more := occurrences(text, written) > occurrences(before, written)
			kept := occurrences(text, heard) >= occurrences(before, heard)
			switch {
			case more && !kept:
				v.Fixed++
			case kept && !more:
				v.Broken++
			}
		}
	}
	out := make([]Verdict, 0, len(byChange))
	for _, v := range byChange {
		out = append(out, *v)
	}
	slices.SortFunc(out, func(a, b Verdict) int {
		return cmp.Or(b.Times-a.Times, strings.Compare(a.Heard, b.Heard), strings.Compare(a.Written, b.Written))
	})
	return out
}

func occurrences(text, run []string) int {
	n := 0
	for i := 0; len(run) > 0 && i+len(run) <= len(text); i++ {
		if slices.Equal(text[i:i+len(run)], run) {
			n++
		}
	}
	return n
}
