package timelineplan

import (
	"encoding/json"
	"testing"
)

func FuzzDecode(f *testing.F) {
	f.Add([]byte(`{"schema_version":"1.0","canvas":{"width":1080,"height":1920,"fps":60},"tracks":[{"id":"v1","kind":"video","items":[{"id":"a","asset_id":"6f0b6f1e-6f5c-4a83-9a55-0a4c1b7f3a10","start_seconds":0,"duration_seconds":2,"source_in_seconds":0,"source_out_seconds":2}]}],"overlays":[],"transitions":[{"id":"t","after_item":"a","kind":"crossfade","duration_seconds":0.5}],"music":{"key":""}}`))
	f.Add([]byte(`{}`))
	f.Fuzz(func(t *testing.T, body []byte) {
		doc, err := Decode(body)
		if err != nil || doc.Validate() != nil {
			return
		}
		for _, at := range []float64{-1, 0, 0.5, 1e9} {
			Evaluate(doc, at)
		}
		saved, err := json.Marshal(doc)
		if err != nil {
			t.Fatalf("a valid timeline cannot be saved: %v", err)
		}
		again, err := Decode(saved)
		if err != nil {
			t.Fatalf("a saved timeline does not load again: %v\n%s", err, saved)
		}
		if err := again.Validate(); err != nil {
			t.Fatalf("a saved timeline is no longer valid: %v\n%s", err, saved)
		}
	})
}
