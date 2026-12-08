package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/rechedev9/cliphub/internal/events"
)

func readNextSSEEvent(t *testing.T, reader *bufio.Reader) (string, events.Event) {
	t.Helper()
	var eventName string
	var dataLine string
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("read SSE line: %v", err)
		}
		trimmed := strings.TrimRight(line, "\r\n")
		if trimmed == "" {
			if eventName == "" && dataLine == "" {
				continue
			}
			var payload events.Event
			if err := json.Unmarshal([]byte(dataLine), &payload); err != nil {
				t.Fatalf("unmarshal SSE payload %q: %v", dataLine, err)
			}
			return eventName, payload
		}
		if strings.HasPrefix(trimmed, ":") {
			continue
		}
		if after, ok := strings.CutPrefix(trimmed, "event:"); ok {
			eventName = strings.TrimSpace(after)
			continue
		}
		if after, ok := strings.CutPrefix(trimmed, "data:"); ok {
			dataLine = strings.TrimSpace(after)
		}
	}
}

func TestServeEventsStreamsConnectedAndInvalidations(t *testing.T) {
	broker := events.NewBroker()
	defer broker.Close()

	h := NewHandlers(
		newFakeRepo(),
		newFakeStorage(),
		&fakeQueue{},
		WithEventBroker(broker),
		WithMutationToken("secret-token"),
		WithRequireReadAuth(true),
	)
	srv := httptest.NewServer(Routes(h))
	defer srv.Close()

	unauthReq, err := http.NewRequest(http.MethodGet, srv.URL+"/api/events", nil)
	if err != nil {
		t.Fatalf("new unauth request: %v", err)
	}
	unauthResp, err := srv.Client().Do(unauthReq)
	if err != nil {
		t.Fatalf("do unauth request: %v", err)
	}
	_ = unauthResp.Body.Close()
	if unauthResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("unauthenticated status = %d, want %d", unauthResp.StatusCode, http.StatusUnauthorized)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/events", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("X-ClipHub-Token", "secret-token")

	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatalf("connect SSE: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("SSE status = %d, want %d", resp.StatusCode, http.StatusOK)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
		t.Fatalf("Content-Type = %q, want text/event-stream", ct)
	}
	if cc := resp.Header.Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("Cache-Control = %q, want no-cache", cc)
	}

	reader := bufio.NewReader(resp.Body)
	name, ev := readNextSSEEvent(t, reader)
	if name != string(events.TopicConnected) || ev.Topic != events.TopicConnected {
		t.Fatalf("initial event = (%q, %+v), want connected", name, ev)
	}

	broker.Publish(events.Event{Topic: events.TopicJobs, Action: "parsing", ID: "job-123"})
	name, ev = readNextSSEEvent(t, reader)
	if name != string(events.TopicJobs) || ev.Topic != events.TopicJobs || ev.Action != "parsing" || ev.ID != "job-123" {
		t.Fatalf("published event = (%q, %+v), want jobs/parsing/job-123", name, ev)
	}

	broker.Publish(events.Event{Topic: events.TopicAutopilot, Action: "discovered"})
	name, ev = readNextSSEEvent(t, reader)
	if name != string(events.TopicAutopilot) || ev.Topic != events.TopicAutopilot || ev.Action != "discovered" {
		t.Fatalf("published event = (%q, %+v), want autopilot/discovered", name, ev)
	}

	cancel()
	_ = resp.Body.Close()

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		broker.Publish(events.Event{Topic: events.TopicVideos, Action: "ready", ID: "job-123"})
		time.Sleep(10 * time.Millisecond)
	}
}
