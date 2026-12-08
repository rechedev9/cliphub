package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

const (
	sseKeepaliveInterval = 15 * time.Second
	sseWriteTimeout      = 5 * time.Second
)

func WithEventBroker(broker *events.Broker) Option {
	return func(h *Handlers) {
		h.events = broker
	}
}

func (h *Handlers) publishEvent(topic events.Topic, action, id string) {
	if h == nil || h.events == nil {
		return
	}
	h.events.Publish(events.Event{
		Topic:  topic,
		Action: action,
		ID:     id,
	})
}

func isSSEResponse(method, requestPath string) bool {
	return method == http.MethodGet && requestPath == "/api/events"
}

func (h *Handlers) ServeEvents(w http.ResponseWriter, r *http.Request) {
	if h.events == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "event stream is not available")
		return
	}
	ch, unsubscribe := h.events.Subscribe()
	defer unsubscribe()

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	controller := http.NewResponseController(w)
	if err := writeSSEEvent(w, controller, events.Event{
		Topic:     events.TopicConnected,
		Timestamp: time.Now().UTC(),
	}); err != nil {
		return
	}

	ticker := time.NewTicker(sseKeepaliveInterval)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-h.events.Done():
			return
		case ev := <-ch:
			if err := writeSSEEvent(w, controller, ev); err != nil {
				return
			}
		case <-ticker.C:
			if err := writeSSEKeepalive(w, controller); err != nil {
				return
			}
		}
	}
}

func writeSSEEvent(w http.ResponseWriter, controller *http.ResponseController, ev events.Event) error {
	payload, err := json.Marshal(ev)
	if err != nil {
		return err
	}
	_ = controller.SetWriteDeadline(time.Now().Add(sseWriteTimeout))
	defer func() { _ = controller.SetWriteDeadline(time.Time{}) }()
	if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.Topic, payload); err != nil {
		return err
	}
	return controller.Flush()
}

func writeSSEKeepalive(w http.ResponseWriter, controller *http.ResponseController) error {
	_ = controller.SetWriteDeadline(time.Now().Add(sseWriteTimeout))
	defer func() { _ = controller.SetWriteDeadline(time.Time{}) }()
	if _, err := w.Write([]byte(": keepalive\n\n")); err != nil {
		return err
	}
	return controller.Flush()
}

func (h *Handlers) writeStreamRenderState(state streamclips.RenderState) error {
	if err := streamclips.ValidateRenderStateArtifacts(state); err != nil {
		return fmt.Errorf("validate stream render state artifacts: %w", err)
	}
	key, err := streamclips.RenderStateKey(state.JobID, state.Variant)
	if err != nil {
		return err
	}
	b, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	if err := h.storage.Put(key, bytes.NewReader(append(b, '\n'))); err != nil {
		return err
	}
	h.publishEvent(events.TopicStreams, "render_"+string(state.Status), state.JobID.String())
	if state.Status == streamclips.StatusRendered {
		h.publishEvent(events.TopicVideos, "rendered", state.JobID.String())
	}
	return nil
}
