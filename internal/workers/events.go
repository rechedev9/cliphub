package workers

import (
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/events"
)

func (w *RecordWorker) UseEvents(pub events.Publisher) {
	w.events = pub
}

func (w *RenderWorker) UseEvents(pub events.Publisher) {
	w.events = pub
}

func (w *StreamRenderWorker) UseEvents(pub events.Publisher) {
	w.events = pub
}

func (w *AcquireWorker) UseEvents(pub events.Publisher) {
	w.events = pub
}

func (w *TacticalWorker) UseEvents(pub events.Publisher) {
	w.events = pub
}

func publishWorkerEvent(pub events.Publisher, topic events.Topic, action, id string) {
	if pub == nil {
		return
	}
	pub.Publish(events.Event{
		Topic:  topic,
		Action: action,
		ID:     id,
	})
}

type progressEventThrottle struct {
	mu       sync.Mutex
	interval time.Duration
	last     map[uuid.UUID]time.Time
}

func newProgressEventThrottle(interval time.Duration) *progressEventThrottle {
	return &progressEventThrottle{
		interval: interval,
		last:     make(map[uuid.UUID]time.Time),
	}
}

func (t *progressEventThrottle) allow(id uuid.UUID) bool {
	if t == nil {
		return true
	}
	now := time.Now()
	t.mu.Lock()
	defer t.mu.Unlock()
	if prev, ok := t.last[id]; ok && now.Sub(prev) < t.interval {
		return false
	}
	t.last[id] = now
	return true
}

func (t *progressEventThrottle) clear(id uuid.UUID) {
	if t == nil {
		return
	}
	t.mu.Lock()
	delete(t.last, id)
	t.mu.Unlock()
}
