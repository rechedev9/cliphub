package streamclips

import (
	"encoding/json"
	"testing"
)

func FuzzDecodeEditPlan(f *testing.F) {
	f.Add([]byte(`{"schema_version":"1.0","variant":"streamer-vertical-stack","clips":[{"id":"clip-001","title":"Clip","start_seconds":0,"end_seconds":20,"killfeed_kills":2}],"captions":{}}`))
	f.Add([]byte(`{"clips":null}`))
	f.Fuzz(func(t *testing.T, body []byte) {
		plan, err := DecodeEditPlan(body)
		if err != nil || plan.ValidateForRender(600) != nil {
			return
		}
		saved, err := json.Marshal(plan)
		if err != nil {
			t.Fatalf("a valid plan cannot be saved: %v", err)
		}
		again, err := DecodeEditPlan(saved)
		if err != nil {
			t.Fatalf("a saved plan does not load again: %v\n%s", err, saved)
		}
		if err := again.ValidateForRender(600); err != nil {
			t.Fatalf("a saved plan is no longer valid: %v\n%s", err, saved)
		}
	})
}
