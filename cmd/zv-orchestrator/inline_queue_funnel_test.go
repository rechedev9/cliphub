package main

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/obs"
	tasktypes "github.com/rechedev9/cliphub/internal/tasks"
)

func TestInlineQueueRecordsFunnelMilestonesWithoutPII(t *testing.T) {
	rec, err := obs.New(t.TempDir())
	if err != nil {
		t.Fatalf("obs.New: %v", err)
	}
	queue := newInlineQueue(nil, 1).withObservability(rec)
	queue.recordAttemptSpan(tasktypes.TypeRecordDemo, nil, 500*time.Millisecond)
	queue.recordAttemptSpan(tasktypes.TypeRenderVariant, errors.New("C:\\Users\\name\\demo.dem"), 1250*time.Millisecond)
	queue.recordAttemptSpan(tasktypes.TypeParseDemo, nil, 100*time.Millisecond)

	b, err := os.ReadFile(rec.FunnelPath())
	if err != nil {
		t.Fatalf("read funnel: %v", err)
	}
	if strings.Contains(string(b), "Users") || strings.Contains(string(b), "demo.dem") {
		t.Fatalf("funnel leaked handler error: %s", b)
	}
	lines := strings.Split(strings.TrimSpace(string(b)), "\n")
	if len(lines) != 2 {
		t.Fatalf("funnel lines = %d, want 2: %s", len(lines), b)
	}
	var first, second obs.FunnelEvent
	if err := json.Unmarshal([]byte(lines[0]), &first); err != nil {
		t.Fatalf("unmarshal first: %v", err)
	}
	if err := json.Unmarshal([]byte(lines[1]), &second); err != nil {
		t.Fatalf("unmarshal second: %v", err)
	}
	if first.Name != "funnel.capture_completed" || first.Outcome != "ok" {
		t.Fatalf("first = %+v", first)
	}
	if second.Name != "funnel.render_completed" || second.Outcome != "error" {
		t.Fatalf("second = %+v", second)
	}
}
